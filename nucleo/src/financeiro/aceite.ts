/**
 * A conta a receber do aceite da proposta (M10-06, decisão 0089):
 * 1. O aceite cria o lançamento a receber com o valor da proposta, o contato, o negócio e o projeto, nas condições de
 *    pagamento dela (à vista ou em parcelas mensais, a forma e os dias até o primeiro vencimento), na categoria de
 *    receita do funil e com a pessoa que cuida do negócio como responsável. Uma vez só: a proposta guarda o lançamento.
 * 2. Com "gerar cobrança ao aceitar" no funil e o Asaas ligado, gera a cobrança de cada parcela e manda a primeira pela
 *    conversa da proposta (decisão D: o cliente já aceitou o valor). Na venda sem humano, gera e manda mesmo sem a
 *    opção, porque não há pessoa na conversa para cobrar.
 * 3. Sem o Asaas (ou sem a opção), o lançamento nasce em aberto e o aviso do aceite pede para cobrar.
 * 5. Os canais da cobrança (M10-14, decisão 0097), os do funil ou os da empresa: a mensagem com o link vai pela
 *    conversa só com o WhatsApp nos canais, e o e-mail da venda fechada só com o e-mail. No silêncio da cobrança, a
 *    mensagem espera o fim dele (quem leva à fila calcula).
 * 4. Itens recorrentes do catálogo (mensal ou anual): o primeiro período entra na conta a receber do aceite, e o
 *    aceite cria o contrato recorrente (M10-07, um por periodicidade) com esses itens, no preço da proposta, que lança
 *    os períodos seguintes sozinho. Se o contrato não puder ser criado, o aceite segue e o aviso diz o motivo.
 */
import type { CondicoesDePagamento, Lancamento } from "@mago-os/contratos";
import type pg from "pg";
import { asaasLigado, cancelarCobranca, gerarCobranca, type ServicosDeCobranca } from "./cobrancas.ts";
import { criarContrato, vencimentoSeguinte } from "./contratos.ts";
import { agendarEmailDaVenda, emailDoContato } from "./emails.ts";
import { buscarLancamento, criarLancamento, hojeNaEmpresa } from "./lancamentos.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";
import { canaisDoFunil } from "./regras-da-cobranca.ts";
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
  /** Os itens da proposta (os recorrentes viram o contrato). */
  itens: {
    itemId: string;
    nome: string;
    quantidade: number;
    precoCentavos: number;
    descontoPorcento: number;
  }[];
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
  const recorrencia = new Map(
    (
      await c.query<{ id: string; recorrencia: "mensal" | "anual" }>(
        `select id, recorrencia from itens_do_catalogo
          where empresa_id = empresa_ativa() and id = any($1::uuid[]) and recorrencia <> 'avulso'`,
        [a.itens.map((i) => i.itemId)],
      )
    ).rows.map((x) => [x.id, x.recorrencia]),
  );
  const recorrentes = a.itens.filter((i) => recorrencia.has(i.itemId)).map((i) => i.nome);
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
            observacoes:
              `Itens recorrentes (o primeiro período; os seguintes vêm do contrato): ${recorrentes.join(", ")}.`.slice(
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
  // O e-mail da venda fechada (M10-13): sai pela rotina, depois desta transação, com os links das cobranças que
  // nascerem aqui (ou sem eles, dizendo que a cobrança vem depois).
  const canais = await canaisDoFunil(c, a.funilId);
  if (canais.includes("email"))
    await agendarEmailDaVenda(c, { propostaId: a.propostaId, contatoId: a.contatoId, lancamentoIds: ids });
  const lembrete = await contratoDoAceite(c, a, recorrencia, {
    responsavel,
    categoria: funil?.categoria ?? null,
    vencimento,
    hoje,
  });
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

  // A primeira cobrança vai pela conversa da proposta (aberta), como mensagem da empresa, se o WhatsApp estiver nos
  // canais da cobrança; senão, só o e-mail da venda leva os links.
  const link = links[0];
  if (!canais.includes("whatsapp"))
    return {
      lancamentoId: primeiro,
      responsavelId: responsavel,
      mensagemId: null,
      nota: (await emailDoContato(c, a.contatoId))
        ? `A cobrança foi gerada no Asaas e vai pelo e-mail da venda (o WhatsApp está fora dos canais da cobrança).${lembrete}`
        : `A cobrança foi gerada no Asaas, mas o cliente não tem e-mail e o WhatsApp está fora dos canais da cobrança: mande pela ficha do lançamento.${lembrete}`,
    };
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
      nota:
        link && canais.includes("email") && (await emailDoContato(c, a.contatoId))
          ? `A cobrança foi gerada no Asaas e vai pelo e-mail da venda (não havia conversa aberta para mandar).${lembrete}`
          : `A cobrança foi gerada no Asaas, mas não havia conversa aberta para mandar: mande pela ficha do lançamento.${lembrete}`,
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

/**
 * O contrato recorrente dos itens mensais ou anuais da proposta (um por periodicidade): começa no aceite, vence no
 * mesmo dia do primeiro vencimento e lança a partir do período seguinte (o primeiro já está na conta do aceite).
 * Devolve a frase para o aviso. Se não der para criar (item arquivado, por exemplo), o aceite segue e a frase diz.
 */
async function contratoDoAceite(
  c: pg.PoolClient,
  a: AceiteParaCobrar,
  recorrencia: Map<string, "mensal" | "anual">,
  d: { responsavel: string; categoria: string | null; vencimento: string; hoje: string },
): Promise<string> {
  const criados: string[] = [];
  let falha = "";
  for (const periodicidade of ["mensal", "anual"] as const) {
    const itens = a.itens.filter((i) => recorrencia.get(i.itemId) === periodicidade);
    if (!itens.length) continue;
    const ambos = new Set(recorrencia.values()).size > 1;
    try {
      await c.query("savepoint contrato_do_aceite");
      await criarContrato(
        c,
        { pessoaId: d.responsavel },
        {
          titulo: `Proposta Nº ${a.numero}: ${a.titulo}${ambos ? ` (${periodicidade})` : ""}`.slice(0, 200),
          contatoId: a.contatoId,
          negocioId: a.negocioId,
          itens: itens.map((i) => ({
            itemId: i.itemId,
            nome: i.nome,
            quantidade: i.quantidade,
            precoCentavos: Math.round(i.precoCentavos * (1 - i.descontoPorcento / 100)),
          })),
          moeda: a.moeda as Lancamento["moeda"],
          periodicidade,
          diaDoVencimento: Number(d.vencimento.slice(8, 10)),
          inicio: d.hoje,
          primeiroVencimento: vencimentoSeguinte(
            d.vencimento,
            periodicidade,
            Number(d.vencimento.slice(8, 10)),
          ),
          formaDePagamento: a.pagamento.forma,
          ...(d.categoria ? { categoriaId: d.categoria } : {}),
          responsavelId: d.responsavel,
        },
        d.hoje,
        { propostaId: a.propostaId },
      );
      await c.query("release savepoint contrato_do_aceite");
      criados.push(periodicidade === "mensal" ? "mensal" : "anual");
    } catch (erro) {
      await c.query("rollback to savepoint contrato_do_aceite");
      const motivo = erro instanceof RecusaDoFinanceiro ? ` (${erro.message})` : "";
      falha += ` Os itens recorrentes (${itens.map((i) => i.nome).join(", ")}) entraram só no primeiro período e o contrato não foi criado${motivo}: crie em Financeiro > Contratos.`;
    }
  }
  if (!criados.length) return falha;
  return (
    (criados.length > 1
      ? " Os itens recorrentes viraram os contratos mensal e anual, que lançam os próximos períodos sozinhos."
      : ` Os itens recorrentes viraram um contrato ${criados[0]}, que lança os próximos períodos sozinho.`) +
    falha
  );
}
