/**
 * A conta a receber do aceite da proposta (M10-06, decisão 0089):
 * 1. O aceite cria o lançamento a receber com o valor da proposta, o contato, o negócio e o projeto, nas condições de
 *    pagamento dela (à vista ou em parcelas mensais, a forma e os dias até o primeiro vencimento), na categoria de
 *    receita do funil e com a pessoa que cuida do negócio como responsável. Uma vez só: a proposta guarda o lançamento.
 * 2. Com "gerar cobrança ao aceitar" no funil e o Asaas ligado, gera a cobrança de cada parcela e manda a primeira pela
 *    conversa da proposta (decisão D: o cliente já aceitou o valor). Na venda sem humano, gera e manda mesmo sem a
 *    opção, porque não há pessoa na conversa para cobrar.
 * 3. Sem o Asaas (ou sem a opção), o lançamento nasce em aberto e o aviso do aceite pede para cobrar.
 * 4. Itens recorrentes (mensal ou anual): por enquanto entra o primeiro período, e o aviso lembra que os seguintes
 *    ficam para a mensalidade (M10-07).
 */
import type { CondicoesDePagamento, Lancamento } from "@mago-os/contratos";
import type pg from "pg";
import { cancelarCobranca, gerarCobranca, type ServicosDeCobranca } from "./cobrancas.ts";
import { buscarLancamento, criarLancamento, hojeNaEmpresa } from "./lancamentos.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

export interface AceiteParaCobrar {
  propostaId: string;
  numero: number;
  titulo: string;
  valorCentavos: number;
  moeda: string;
  pagamento: CondicoesDePagamento;
  contatoId: string;
  contatoNome: string;
  negocioId: string;
  funilId: string;
  projetoId: string | null;
  /** A pessoa que cuida do negócio (nula: quem cuida do financeiro). */
  responsavelId: string | null;
  /** A conversa por onde a proposta foi (para mandar a cobrança). */
  conversaId: string | null;
  /** A venda sem humano (M9-11): gera e manda a cobrança mesmo sem a opção do funil. */
  semHumano: boolean;
  /** Os itens do catálogo da proposta (para achar os recorrentes). */
  itemIds: string[];
}

export interface CobrancaDoAceite {
  lancamentoId: string;
  /** Quem ficou responsável pela conta a receber. */
  responsavelId: string;
  /** A mensagem com o link, a levar à fila de envio depois do commit. */
  mensagemId: string | null;
  /** Uma frase para o aviso do aceite (o que aconteceu e o que falta fazer). */
  nota: string;
}

const somarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const diaBr = (dia: string) => dia.split("-").reverse().join("/");

async function asaasLigado(c: pg.PoolClient): Promise<boolean> {
  const r = await c.query(
    "select 1 from contas_de_pagamentos where empresa_id = empresa_ativa() and gateway = 'asaas' and situacao <> 'desligada'",
  );
  return (r.rowCount ?? 0) > 0;
}

/** Cria a conta a receber do aceite e, se for o caso, as cobranças. Devolve nulo se a proposta não tem valor. */
export async function cobrarOAceite(
  c: pg.PoolClient,
  servicos: ServicosDeCobranca | null,
  empresaId: string,
  a: AceiteParaCobrar,
): Promise<CobrancaDoAceite | null> {
  if (a.valorCentavos <= 0) return null;
  const ja = await c.query<{ lancamento_id: string | null }>(
    "select lancamento_id from propostas where id = $1 and empresa_id = empresa_ativa() for update",
    [a.propostaId],
  );
  if (ja.rows[0]?.lancamento_id) return null;
  const funil = (
    await c.query<{ gerar: boolean; categoria: string | null }>(
      `select f.gerar_cobranca_ao_aceitar as gerar, f.categoria_da_receita_id as categoria from funis f
        where f.id = $1 and f.empresa_id = empresa_ativa()`,
      [a.funilId],
    )
  ).rows[0];
  const recorrentes = (
    await c.query<{ nome: string }>(
      `select nome from itens_do_catalogo
        where empresa_id = empresa_ativa() and id = any($1::uuid[]) and recorrencia <> 'avulso' order by nome`,
      [a.itemIds],
    )
  ).rows.map((x) => x.nome);
  const responsavel = a.responsavelId ?? (await quemCuidaDoFinanceiro(c))[0] ?? null;
  if (!responsavel) throw new RecusaDoFinanceiro("Ninguém ativo para cuidar da conta a receber.");
  const hoje = await hojeNaEmpresa(c);
  const vencimento = somarDias(hoje, a.pagamento.diasParaPagar);
  const ids = await criarLancamento(
    c,
    { pessoaId: responsavel },
    {
      tipo: "receita",
      descricao: `Proposta Nº ${a.numero}: ${a.titulo}`.slice(0, 300),
      valorCentavos: a.valorCentavos,
      moeda: a.moeda as Lancamento["moeda"],
      vencimento,
      ...(a.pagamento.parcelas > 1 ? { parcelas: a.pagamento.parcelas } : {}),
      ...(funil?.categoria ? { categoriaId: funil.categoria } : {}),
      contatoId: a.contatoId,
      negocioId: a.negocioId,
      ...(a.projetoId ? { projetoId: a.projetoId } : {}),
      responsavelId: responsavel,
      ...(recorrentes.length
        ? {
            observacoes: `Itens recorrentes (só o primeiro período): ${recorrentes.join(", ")}.`.slice(
              0,
              2000,
            ),
          }
        : {}),
    },
    hoje,
  );
  const primeiro = ids[0] as string;
  await c.query("update propostas set lancamento_id = $2 where id = $1 and empresa_id = empresa_ativa()", [
    a.propostaId,
    primeiro,
  ]);
  const lembrete = recorrentes.length
    ? ` Os itens recorrentes (${recorrentes.join(", ")}) entraram só no primeiro período: lance os seguintes.`
    : "";
  const deParcelas = a.pagamento.parcelas > 1 ? ` em ${a.pagamento.parcelas} parcelas` : "";
  const semCobrar = `A conta a receber foi lançada${deParcelas}, com vencimento em ${diaBr(vencimento)}: cobre o cliente.${lembrete}`;
  const gerar = (funil?.gerar || a.semHumano) && servicos && a.moeda === "BRL" && (await asaasLigado(c));
  if (!gerar)
    return { lancamentoId: primeiro, responsavelId: responsavel, mensagemId: null, nota: semCobrar };

  // As cobranças de cada parcela; se o Asaas recusar (sem CPF, por exemplo), fica o lançamento e o aviso diz o motivo.
  const links: string[] = [];
  const cobrancas: string[] = [];
  try {
    await c.query("savepoint cobrancas_do_aceite");
    for (const id of ids) {
      const l = (await buscarLancamento(c, id, { tipo: "tudo" }, hoje)) as Lancamento;
      const cb = await gerarCobranca(
        c,
        servicos,
        empresaId,
        { pessoaId: null, agenteId: null },
        l,
        { forma: a.pagamento.forma },
        hoje,
      );
      cobrancas.push(cb.id);
      if (cb.link) links.push(cb.link);
    }
    await c.query("release savepoint cobrancas_do_aceite");
  } catch (erro) {
    // As que já foram criadas no Asaas saem de lá antes de o banco voltar atrás.
    for (const id of cobrancas) await cancelarCobranca(c, servicos, empresaId, id).catch(() => undefined);
    await c.query("rollback to savepoint cobrancas_do_aceite");
    const motivo = erro instanceof RecusaDoFinanceiro ? ` (${erro.message})` : "";
    return {
      lancamentoId: primeiro,
      responsavelId: responsavel,
      mensagemId: null,
      nota: `A conta a receber foi lançada, mas a cobrança não foi gerada no Asaas${motivo}: gere pela ficha do lançamento.${lembrete}`,
    };
  }

  // A primeira cobrança vai pela conversa da proposta (aberta), como mensagem da empresa.
  const link = links[0];
  const conversa = a.conversaId
    ? (
        await c.query<{ id: string; canal_id: string }>(
          `select id, canal_id from conversas_com_contatos
            where id = $1 and empresa_id = empresa_ativa() and contato_id = $2 and situacao <> 'resolvida'`,
          [a.conversaId, a.contatoId],
        )
      ).rows[0]
    : undefined;
  if (!link || !conversa)
    return {
      lancamentoId: primeiro,
      responsavelId: responsavel,
      mensagemId: null,
      nota: `A cobrança foi gerada no Asaas, mas não havia conversa aberta para mandar: mande pela ficha do lançamento.${lembrete}`,
    };
  const nome = a.contatoNome.trim().split(/\s+/)[0] ?? "";
  const texto =
    a.pagamento.parcelas > 1
      ? `Olá, ${nome}! Obrigado por aceitar a proposta Nº ${a.numero}. Segue o link para pagar a primeira parcela, com vencimento em ${diaBr(vencimento)}: ${link}`
      : `Olá, ${nome}! Obrigado por aceitar a proposta Nº ${a.numero}. Segue o link para pagar, com vencimento em ${diaBr(vencimento)}: ${link}`;
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
     values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
    [conversa.id, conversa.canal_id, texto],
  );
  await c.query(
    "update cobrancas set enviada_em = now(), atualizada_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [cobrancas[0]],
  );
  return {
    lancamentoId: primeiro,
    responsavelId: responsavel,
    mensagemId: m.rows[0]?.id as string,
    nota: `A cobrança foi gerada no Asaas e mandada pela conversa${deParcelas ? ` (a primeira de ${a.pagamento.parcelas} parcelas)` : ""}.${lembrete}`,
  };
}
