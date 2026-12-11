/**
 * Contas de pagamentos e avisos dos gateways (M10-04, decisão 0087).
 *
 * - A chave de API fica no cofre da empresa (rótulo "pagamentos:<id da conta>") e só é aberta para falar com o gateway.
 * - O token dos avisos é gerado aqui, mandado ao gateway no cadastro e guardado só como SHA-256.
 * - A conta do gateway tem uma conta no financeiro (a carteira), criada ao ligar, onde caem os pagamentos.
 * - Cada aviso é guardado uma vez pelo id do evento: o repetido só soma em "vezes" (o gateway entrega "pelo menos uma
 *   vez") e não volta a ser processado.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type {
  AmbienteDoGateway,
  AvisoDePagamento,
  AvisoRecebido,
  ConectorDePagamentos,
  ContaDePagamentos,
  GatewayDePagamento,
  PedidoDeMudarContaDePagamentos,
} from "@mago-os/contratos";
import { NOMES_DOS_GATEWAYS } from "@mago-os/contratos";
import type pg from "pg";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { comEmpresa } from "../empresa.ts";
import { criarConectorDoAsaas, lerAvisoDoAsaas } from "./asaas.ts";

/** Cria o conector de um gateway com a chave aberta (nos testes, o falso). */
export type FabricaDeConectores = (
  gateway: GatewayDePagamento,
  ambiente: AmbienteDoGateway,
  chave: string,
) => ConectorDePagamentos;

export const conectoresDeVerdade: FabricaDeConectores = (gateway, ambiente, chave) => {
  switch (gateway) {
    case "asaas":
      return criarConectorDoAsaas({ ambiente, chave });
  }
};

/** Lê o corpo de um aviso de cada gateway (não precisa da chave). */
export const LEITORES_DE_AVISO: Record<GatewayDePagamento, (corpo: unknown) => AvisoDePagamento | null> = {
  asaas: lerAvisoDoAsaas,
};

export const rotuloDaChave = (contaId: string) => `pagamentos:${contaId}`;
export const resumoDoToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
/** 43 caracteres aleatórios (base64url): passa nas regras do Asaas (de 32 a 255, sem espaço nem sequência). */
export const gerarTokenDosAvisos = () => randomBytes(32).toString("base64url");

export function enderecoDosAvisos(urlPublica: string, gateway: GatewayDePagamento, contaId: string) {
  return `${urlPublica.replace(/\/+$/, "")}/api/publico/pagamentos/${gateway}/${contaId}`;
}

interface LinhaDaConta {
  id: string;
  gateway: GatewayDePagamento;
  ambiente: AmbienteDoGateway;
  situacao: ContaDePagamentos["situacao"];
  chave_cifrada: Buffer;
  final_da_chave: string;
  avisos_no_gateway_id: string | null;
  conta_financeira_id: string;
  notificacoes_do_gateway: boolean;
  juros_ao_mes: string;
  multa: string;
  desconto: string;
  falha: string | null;
  falhando_desde: Date | null;
  ultimo_aviso_em: Date | null;
  ligada_em: Date;
}

const COLUNAS = `id, gateway, ambiente, situacao, chave_cifrada, final_da_chave, avisos_no_gateway_id,
  conta_financeira_id, notificacoes_do_gateway, juros_ao_mes, multa, desconto, falha, falhando_desde, ultimo_aviso_em, ligada_em`;

export interface ContaComChave {
  conta: ContaDePagamentos;
  avisosNoGatewayId: string | null;
  chaveCifrada: Buffer;
}

function paraConta(l: LinhaDaConta, urlPublica: string): ContaComChave {
  return {
    conta: {
      id: l.id,
      gateway: l.gateway,
      ambiente: l.ambiente,
      situacao: l.situacao,
      finalDaChave: l.final_da_chave,
      contaFinanceiraId: l.conta_financeira_id,
      notificacoesDoGateway: l.notificacoes_do_gateway,
      jurosAoMes: Number(l.juros_ao_mes),
      multa: Number(l.multa),
      desconto: Number(l.desconto),
      enderecoDosAvisos: enderecoDosAvisos(urlPublica, l.gateway, l.id),
      falha: l.falha,
      falhandoDesde: l.falhando_desde?.toISOString() ?? null,
      ultimoAvisoEm: l.ultimo_aviso_em?.toISOString() ?? null,
      ligadaEm: l.ligada_em.toISOString(),
    },
    avisosNoGatewayId: l.avisos_no_gateway_id,
    chaveCifrada: l.chave_cifrada,
  };
}

export async function listarContasDePagamentos(
  c: pg.PoolClient,
  urlPublica: string,
): Promise<ContaComChave[]> {
  const r = await c.query<LinhaDaConta>(`select ${COLUNAS} from contas_de_pagamentos order by gateway`);
  return r.rows.map((l) => paraConta(l, urlPublica));
}

export async function buscarContaDePagamentos(
  c: pg.PoolClient,
  urlPublica: string,
  filtro: { id: string } | { gateway: GatewayDePagamento },
): Promise<ContaComChave | null> {
  const r =
    "id" in filtro
      ? await c.query<LinhaDaConta>(`select ${COLUNAS} from contas_de_pagamentos where id = $1`, [filtro.id])
      : await c.query<LinhaDaConta>(`select ${COLUNAS} from contas_de_pagamentos where gateway = $1`, [
          filtro.gateway,
        ]);
  const l = r.rows[0];
  return l ? paraConta(l, urlPublica) : null;
}

/** Um id novo para a conta (antes de gravar, porque o endereço dos avisos leva o id). */
export async function novoIdDeConta(c: pg.PoolClient): Promise<string> {
  const r = await c.query<{ id: string }>("select uuidv7() as id");
  return (r.rows[0] as { id: string }).id;
}

export interface DadosParaGravar {
  id: string;
  gateway: GatewayDePagamento;
  ambiente: AmbienteDoGateway;
  chave: string;
  token: string;
  avisosNoGatewayId: string;
  notificacoesDoGateway: boolean;
  pessoaId: string;
}

/**
 * Grava a conta ligada (nova ou com a chave trocada). Na primeira vez, cria a carteira do gateway no financeiro (uma
 * conta do tipo carteira de pagamento, em reais, saldo zero de hoje no fuso da empresa).
 */
export async function gravarContaDePagamentos(
  c: pg.PoolClient,
  cofre: Cofre,
  empresaId: string,
  d: DadosParaGravar,
): Promise<void> {
  const antes = await c.query<{ conta_financeira_id: string }>(
    "select conta_financeira_id from contas_de_pagamentos where id = $1 for update",
    [d.id],
  );
  const cifrada = await cofre.guardarSegredo(c, empresaId, rotuloDaChave(d.id), d.chave);
  const final = d.chave.slice(-4);
  if (antes.rows[0]) {
    await c.query(
      `update contas_de_pagamentos
          set ambiente = $2, situacao = 'ligada', chave_cifrada = $3, final_da_chave = $4, resumo_do_token = $5,
              avisos_no_gateway_id = $6, notificacoes_do_gateway = $7, falha = null, falhando_desde = null,
              ligada_por = $8, ligada_em = now(), atualizada_em = now()
        where id = $1`,
      [
        d.id,
        d.ambiente,
        cifrada,
        final,
        resumoDoToken(d.token),
        d.avisosNoGatewayId,
        d.notificacoesDoGateway,
        d.pessoaId,
      ],
    );
    return;
  }
  const carteira = await c.query<{ id: string }>(
    `insert into contas_financeiras (empresa_id, nome, tipo, banco, moeda, saldo_inicial_centavos, saldo_inicial_em,
       criado_por)
     values (empresa_ativa(), $1, 'carteira_de_pagamento', $2, 'BRL', 0,
       (select (now() at time zone coalesce(fuso_horario, 'UTC'))::date from empresas where id = empresa_ativa()), $3)
     returning id`,
    [`Carteira ${NOMES_DOS_GATEWAYS[d.gateway]}`, NOMES_DOS_GATEWAYS[d.gateway], d.pessoaId],
  );
  await c.query(
    `insert into contas_de_pagamentos (id, empresa_id, gateway, ambiente, chave_cifrada, final_da_chave,
       resumo_do_token, avisos_no_gateway_id, conta_financeira_id, notificacoes_do_gateway, ligada_por)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      d.id,
      d.gateway,
      d.ambiente,
      cifrada,
      final,
      resumoDoToken(d.token),
      d.avisosNoGatewayId,
      (carteira.rows[0] as { id: string }).id,
      d.notificacoesDoGateway,
      d.pessoaId,
    ],
  );
}

export async function abrirChave(c: pg.PoolClient, cofre: Cofre, empresaId: string, conta: ContaComChave) {
  return cofre.abrirSegredo(c, empresaId, rotuloDaChave(conta.conta.id), conta.chaveCifrada);
}

/** Muda as notificações do gateway e os juros, a multa e o desconto das cobranças (só o que veio). */
export async function mudarContaDePagamentos(
  c: pg.PoolClient,
  id: string,
  p: PedidoDeMudarContaDePagamentos,
): Promise<boolean> {
  const r = await c.query(
    `update contas_de_pagamentos
        set notificacoes_do_gateway = coalesce($2, notificacoes_do_gateway), juros_ao_mes = coalesce($3, juros_ao_mes),
            multa = coalesce($4, multa), desconto = coalesce($5, desconto), atualizada_em = now()
      where id = $1`,
    [id, p.notificacoesDoGateway ?? null, p.jurosAoMes ?? null, p.multa ?? null, p.desconto ?? null],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function desligarConta(c: pg.PoolClient, id: string): Promise<void> {
  await c.query(
    `update contas_de_pagamentos
        set situacao = 'desligada', avisos_no_gateway_id = null, falha = null, falhando_desde = null,
            atualizada_em = now()
      where id = $1`,
    [id],
  );
}

/**
 * Marca a falha (a chave ou os avisos pararam) ou a limpa (voltou). Devolve verdadeiro quando a conta acabou de passar
 * a "com falha" (para avisar uma vez só).
 */
export async function marcarFalha(c: pg.PoolClient, id: string, falha: string | null): Promise<boolean> {
  const r = await c.query<{ passou: boolean }>(
    falha
      ? `update contas_de_pagamentos n
            set situacao = 'com_falha', falha = $2, falhando_desde = coalesce(n.falhando_desde, now()),
                atualizada_em = now()
           from contas_de_pagamentos v
          where n.id = $1 and v.id = n.id and n.situacao <> 'desligada'
          returning v.situacao = 'ligada' as passou`
      : `update contas_de_pagamentos
            set situacao = 'ligada', falha = null, falhando_desde = null, atualizada_em = now()
          where id = $1 and situacao = 'com_falha'
          returning false as passou`,
    falha ? [id, falha.slice(0, 500)] : [id],
  );
  return r.rows[0]?.passou === true;
}

export async function listarAvisosRecebidos(c: pg.PoolClient, contaId: string): Promise<AvisoRecebido[]> {
  const r = await c.query<{
    id: string;
    evento: string;
    cobranca_no_gateway: string | null;
    situacao: AvisoRecebido["situacao"];
    erro: string | null;
    recebido_em: Date;
    vezes: number;
  }>(
    `select id, evento, cobranca_no_gateway, situacao, erro, recebido_em, vezes from avisos_de_pagamento
      where conta_de_pagamentos_id = $1 order by recebido_em desc limit 30`,
    [contaId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    evento: l.evento,
    cobrancaNoGateway: l.cobranca_no_gateway,
    situacao: l.situacao,
    erro: l.erro,
    recebidoEm: l.recebido_em.toISOString(),
    vezes: l.vezes,
  }));
}

export type ResultadoDoAviso =
  | { tipo: "sem_conta" }
  | { tipo: "token_errado"; empresaId: string }
  | { tipo: "invalido"; empresaId: string }
  | { tipo: "guardado"; empresaId: string; avisoId: string; repetido: boolean; aviso: AvisoDePagamento };

function mesmoResumo(a: string, b: string) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/**
 * Recebe um aviso na rota pública: confere a conta e o token, traduz o corpo e guarda uma vez pelo id do evento. A
 * conta desligada não recebe mais (o endereço foi tirado do gateway).
 */
export async function receberAviso(
  poolApp: pg.Pool,
  gateway: GatewayDePagamento,
  contaId: string,
  token: string | null,
  corpo: unknown,
): Promise<ResultadoDoAviso> {
  const r = await poolApp.query<{
    empresa_id: string;
    gateway: string;
    situacao: string;
    resumo_do_token: string;
  }>("select empresa_id, gateway, situacao, resumo_do_token from conta_de_pagamentos_do_aviso($1)", [
    contaId,
  ]);
  const conta = r.rows[0];
  if (!conta || conta.gateway !== gateway || conta.situacao === "desligada") return { tipo: "sem_conta" };
  if (!token || token.length > 255 || !mesmoResumo(resumoDoToken(token), conta.resumo_do_token))
    return { tipo: "token_errado", empresaId: conta.empresa_id };
  const aviso = LEITORES_DE_AVISO[gateway](corpo);
  if (!aviso) return { tipo: "invalido", empresaId: conta.empresa_id };
  return comEmpresa(poolApp, conta.empresa_id, async (c) => {
    const g = await c.query<{ id: string; novo: boolean }>(
      `insert into avisos_de_pagamento (empresa_id, conta_de_pagamentos_id, id_do_evento, evento, cobranca_no_gateway,
         corpo)
       values (empresa_ativa(), $1, $2, $3, $4, $5)
       on conflict (conta_de_pagamentos_id, id_do_evento)
         do update set vezes = avisos_de_pagamento.vezes + 1, ultima_vez_em = now()
       returning id, (xmax = 0) as novo`,
      [contaId, aviso.idDoEvento, aviso.evento, aviso.cobranca?.id.slice(0, 100) ?? null, corpo],
    );
    await c.query("update contas_de_pagamentos set ultimo_aviso_em = now() where id = $1", [contaId]);
    const l = g.rows[0] as { id: string; novo: boolean };
    return { tipo: "guardado", empresaId: conta.empresa_id, avisoId: l.id, repetido: !l.novo, aviso };
  });
}
