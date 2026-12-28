/**
 * Contas de IA (M4-01): leitura, gravação e os modelos de cada conta. Cada função roda dentro da transação de quem
 * chamou (comPessoa ou comEmpresa), então o banco já isola a empresa. A coluna chave_cifrada só sai daqui para o
 * cofre: as funções que devolvem contas para fora nunca a selecionam.
 */
import {
  type ContaDeIa,
  type ContaDeIaNaLista,
  leImagens,
  type ModeloDaConta,
  type ModeloEscolhido,
  type ModelosDoAgente,
} from "@mago-os/contratos";
import type pg from "pg";
import { FORMATO_UUID } from "../comum.ts";

const COLUNAS = `id, empresa_id, nome, provedor, credencial, endereco, final_da_chave, situacao, ultimo_erro,
  teto_mensal, termos_aceitos_por, termos_aceitos_em, limite_do_plano_ate, testada_em, criada_por, criada_em,
  atualizada_em, modelo_de_transcricao, preco_da_transcricao, modelo_de_voz, preco_da_voz,
  modelo_de_tempo_real, preco_do_tempo_real, voz_reserva, tempo_real_reserva, transcricao_reserva`;

interface LinhaDaConta {
  id: string;
  empresa_id: string;
  nome: string;
  provedor: ContaDeIa["provedor"];
  credencial: ContaDeIa["credencial"];
  endereco: string | null;
  final_da_chave: string;
  situacao: ContaDeIa["situacao"];
  ultimo_erro: string | null;
  teto_mensal: number | null;
  termos_aceitos_por: string | null;
  termos_aceitos_em: Date | null;
  limite_do_plano_ate: Date | null;
  testada_em: Date | null;
  criada_por: string;
  criada_em: Date;
  atualizada_em: Date;
  modelo_de_transcricao: string | null;
  preco_da_transcricao: number | null;
  modelo_de_voz: string | null;
  preco_da_voz: number | null;
  modelo_de_tempo_real: string | null;
  voz_reserva: boolean;
  tempo_real_reserva: boolean;
  transcricao_reserva: boolean;
  preco_do_tempo_real: number | null;
}

function paraConta(l: LinhaDaConta): ContaDeIa {
  return {
    id: l.id,
    empresaId: l.empresa_id,
    nome: l.nome,
    provedor: l.provedor,
    endereco: l.endereco,
    credencial: l.credencial,
    termosAceitosPor: l.termos_aceitos_por,
    termosAceitosEm: l.termos_aceitos_em?.toISOString() ?? null,
    limiteDoPlanoAte: l.limite_do_plano_ate?.toISOString() ?? null,
    finalDaChave: l.final_da_chave,
    situacao: l.situacao,
    ultimoErro: l.ultimo_erro,
    tetoMensal: l.teto_mensal,
    testadaEm: l.testada_em?.toISOString() ?? null,
    transcricao: l.modelo_de_transcricao
      ? {
          modelo: l.modelo_de_transcricao,
          precoPorMinuto: l.preco_da_transcricao,
          reserva: l.transcricao_reserva,
        }
      : null,
    voz: l.modelo_de_voz
      ? { modelo: l.modelo_de_voz, precoPorMinuto: l.preco_da_voz, reserva: l.voz_reserva }
      : null,
    tempoReal: l.modelo_de_tempo_real
      ? {
          modelo: l.modelo_de_tempo_real,
          precoPorMinuto: l.preco_do_tempo_real,
          reserva: l.tempo_real_reserva,
        }
      : null,
    criadaPor: l.criada_por,
    criadaEm: l.criada_em.toISOString(),
    atualizadaEm: l.atualizada_em.toISOString(),
  };
}

export type ContaNaLista = ContaDeIaNaLista;

export async function listarContas(c: pg.PoolClient): Promise<ContaNaLista[]> {
  const r = await c.query<LinhaDaConta & { modelos: number; liberados: number }>(
    `select ${COLUNAS},
            (select count(*)::int from modelos_de_conta_de_ia m where m.conta_id = contas_de_ia.id) as modelos,
            (select count(*)::int from modelos_de_conta_de_ia m
              where m.conta_id = contas_de_ia.id and m.liberado and not m.sumiu) as liberados
       from contas_de_ia where empresa_id = empresa_ativa() order by lower(nome)`,
  );
  return r.rows.map((l) => ({ ...paraConta(l), modelos: l.modelos, liberados: l.liberados }));
}

export async function buscarConta(
  c: pg.PoolClient,
  id: string,
  paraMudar = false,
): Promise<ContaDeIa | null> {
  if (!FORMATO_UUID.test(id)) return null;
  const r = await c.query<LinhaDaConta>(
    `select ${COLUNAS} from contas_de_ia where id = $1 and empresa_id = empresa_ativa() ${paraMudar ? "for update" : ""}`,
    [id],
  );
  return r.rows[0] ? paraConta(r.rows[0]) : null;
}

/** Só para o cofre abrir a chave na hora de chamar o provedor. */
export async function chaveCifradaDaConta(c: pg.PoolClient, id: string): Promise<Buffer | null> {
  const r = await c.query<{ chave_cifrada: Buffer }>(
    "select chave_cifrada from contas_de_ia where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  return r.rows[0]?.chave_cifrada ?? null;
}

export async function novoId(c: pg.PoolClient): Promise<string> {
  const r = await c.query<{ id: string }>("select uuidv7() as id");
  return r.rows[0]?.id as string;
}

export interface DadosDaNovaConta {
  id: string;
  nome: string;
  provedor: ContaDeIa["provedor"];
  credencial: ContaDeIa["credencial"];
  endereco: string | null;
  chaveCifrada: Buffer;
  /** Só na assinatura: quem aceitou o aviso e a versão dele. */
  aceite: { pessoaId: string; versao: number } | null;
  finalDaChave: string;
  tetoMensal: number | null;
  criadaPor: string;
}

export async function gravarConta(c: pg.PoolClient, d: DadosDaNovaConta): Promise<ContaDeIa> {
  const r = await c.query<LinhaDaConta>(
    `insert into contas_de_ia (id, empresa_id, nome, provedor, credencial, endereco, chave_cifrada, final_da_chave,
       teto_mensal, termos_aceitos_por, termos_aceitos_em, versao_do_aviso, testada_em, criada_por)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8, $9, case when $9::uuid is null then null else now() end,
       $10, now(), $11) returning ${COLUNAS}`,
    [
      d.id,
      d.nome.trim(),
      d.provedor,
      d.credencial,
      d.endereco,
      d.chaveCifrada,
      d.finalDaChave,
      d.tetoMensal,
      d.aceite?.pessoaId ?? null,
      d.aceite?.versao ?? null,
      d.criadaPor,
    ],
  );
  return paraConta(r.rows[0] as LinhaDaConta);
}

export async function mudarConta(
  c: pg.PoolClient,
  id: string,
  m: { nome?: string; tetoMensal?: number | null; chaveCifrada?: Buffer; finalDaChave?: string },
): Promise<ContaDeIa> {
  const r = await c.query<LinhaDaConta>(
    `update contas_de_ia set
        nome = coalesce($2, nome),
        teto_mensal = case when $3::boolean then $4::integer else teto_mensal end,
        chave_cifrada = coalesce($5, chave_cifrada),
        final_da_chave = coalesce($6, final_da_chave),
        situacao = case when $5::bytea is null then situacao else 'ativa' end,
        ultimo_erro = case when $5::bytea is null then ultimo_erro else null end,
        testada_em = case when $5::bytea is null then testada_em else now() end,
        limite_do_plano_ate = case when $5::bytea is null then limite_do_plano_ate else null end,
        atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa() returning ${COLUNAS}`,
    [
      id,
      m.nome?.trim() ?? null,
      m.tetoMensal !== undefined,
      m.tetoMensal ?? null,
      m.chaveCifrada ?? null,
      m.finalDaChave ?? null,
    ],
  );
  return paraConta(r.rows[0] as LinhaDaConta);
}

/**
 * Guarda o login renovado do plano (o ChatGPT troca o token de renovação a cada uso), só se o guardado ainda for o
 * que foi lido: uma troca de chave feita no meio do teste vale, e a renovação do login antigo é descartada.
 */
export async function guardarCredencialRenovada(
  c: pg.PoolClient,
  id: string,
  lida: Buffer,
  nova: Buffer,
  finalDaChave: string,
): Promise<boolean> {
  const r = await c.query(
    `update contas_de_ia set chave_cifrada = $3, final_da_chave = $4, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa() and chave_cifrada = $2`,
    [id, lida, nova, finalDaChave],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function marcarTeste(c: pg.PoolClient, id: string, erro: string | null): Promise<ContaDeIa> {
  const r = await c.query<LinhaDaConta>(
    `update contas_de_ia set situacao = $2, ultimo_erro = $3, testada_em = now(), atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa() returning ${COLUNAS}`,
    [id, erro === null ? "ativa" : "com_erro", erro],
  );
  return paraConta(r.rows[0] as LinhaDaConta);
}

export async function apagarConta(c: pg.PoolClient, id: string): Promise<void> {
  await c.query("delete from contas_de_ia where id = $1 and empresa_id = empresa_ativa()", [id]);
}

interface LinhaDoModelo {
  conta_id: string;
  modelo: string;
  liberado: boolean;
  sumiu: boolean;
  descoberto_em: Date;
  le_imagens: boolean | null;
}

const paraModelo = (l: LinhaDoModelo): ModeloDaConta => ({
  contaId: l.conta_id,
  modelo: l.modelo,
  liberado: l.liberado,
  sumiu: l.sumiu,
  descobertoEm: l.descoberto_em.toISOString(),
  leImagens: leImagens(l.modelo, l.le_imagens),
  leImagensMarcado: l.le_imagens,
});

export async function listarModelos(c: pg.PoolClient, contaId: string): Promise<ModeloDaConta[]> {
  const r = await c.query<LinhaDoModelo>(
    `select conta_id, modelo, liberado, sumiu, descoberto_em, le_imagens from modelos_de_conta_de_ia
      where conta_id = $1 and empresa_id = empresa_ativa() order by sumiu, liberado desc, modelo`,
    [contaId],
  );
  return r.rows.map(paraModelo);
}

/**
 * Acerta os modelos da conta com a lista que o provedor devolveu: os novos entram desligados, os que sumiram ficam
 * marcados (e não podem ser escolhidos), os que voltaram deixam de estar marcados. Devolve quantos são novos.
 */
export async function acertarModelos(c: pg.PoolClient, contaId: string, modelos: string[]): Promise<number> {
  // Lista vazia (formato que não conhecemos, ou o provedor com problema): não marca tudo como "saiu", senão os
  // agentes perderiam o modelo com a conta funcionando.
  if (modelos.length === 0) return 0;
  const novos = await c.query(
    `insert into modelos_de_conta_de_ia (empresa_id, conta_id, modelo)
     select empresa_ativa(), $1, m from unnest($2::text[]) as m
     on conflict (conta_id, modelo) do nothing`,
    [contaId, modelos],
  );
  await c.query(
    `update modelos_de_conta_de_ia set sumiu = not (modelo = any($2::text[]))
      where conta_id = $1 and empresa_id = empresa_ativa()`,
    [contaId, modelos],
  );
  return novos.rowCount ?? 0;
}

/** Agentes que usam um modelo (principal ou reserva). */
export async function agentesQueUsam(
  c: pg.PoolClient,
  contaId: string,
  modelos: string[],
): Promise<string[]> {
  const r = await c.query<{ nome: string }>(
    `select nome from agentes where empresa_id = empresa_ativa()
        and ((modelo_principal_conta_id = $1 and modelo_principal = any($2::text[]))
          or (modelo_reserva_conta_id = $1 and modelo_reserva = any($2::text[])))
      order by lower(nome)`,
    [contaId, modelos],
  );
  return r.rows.map((l) => l.nome);
}

export async function liberarModelos(
  c: pg.PoolClient,
  contaId: string,
  mudancas: { modelo: string; liberado: boolean }[],
): Promise<{ liberados: string[]; desligados: string[] }> {
  const liberados: string[] = [];
  const desligados: string[] = [];
  for (const m of mudancas) {
    const r = await c.query(
      `update modelos_de_conta_de_ia set liberado = $3
        where conta_id = $1 and modelo = $2 and empresa_id = empresa_ativa() and liberado <> $3
          and (not $3 or not sumiu)`,
      [contaId, m.modelo, m.liberado],
    );
    if ((r.rowCount ?? 0) > 0) (m.liberado ? liberados : desligados).push(m.modelo);
  }
  return { liberados, desligados };
}

/** Marca se um modelo da conta lê imagens (M12-10); nulo volta a valer o nome. Devolve se o modelo existe. */
export async function marcarLeImagens(
  c: pg.PoolClient,
  contaId: string,
  modelo: string,
  marca: boolean | null,
): Promise<boolean> {
  const r = await c.query(
    `update modelos_de_conta_de_ia set le_imagens = $3
      where conta_id = $1 and modelo = $2 and empresa_id = empresa_ativa()`,
    [contaId, modelo, marca],
  );
  return (r.rowCount ?? 0) > 0;
}

/** O modelo da conta lê imagens (pela marca do administrador ou pelo nome). */
export async function modeloLeImagens(c: pg.PoolClient, contaId: string, modelo: string): Promise<boolean> {
  const r = await c.query<{ le_imagens: boolean | null }>(
    "select le_imagens from modelos_de_conta_de_ia where conta_id = $1 and modelo = $2 and empresa_id = empresa_ativa()",
    [contaId, modelo],
  );
  return leImagens(modelo, r.rows[0]?.le_imagens ?? null);
}

export async function modelosDoAgente(c: pg.PoolClient, agenteId: string): Promise<ModelosDoAgente | null> {
  if (!FORMATO_UUID.test(agenteId)) return null;
  const r = await c.query<{
    pc: string | null;
    pm: string | null;
    rc: string | null;
    rm: string | null;
  }>(
    `select modelo_principal_conta_id as pc, modelo_principal as pm, modelo_reserva_conta_id as rc,
            modelo_reserva as rm
       from agentes where id = $1 and empresa_id = empresa_ativa()`,
    [agenteId],
  );
  const l = r.rows[0];
  if (!l?.pc || !l.pm) return null;
  return {
    principal: { contaId: l.pc, modelo: l.pm },
    reserva: l.rc && l.rm ? { contaId: l.rc, modelo: l.rm } : null,
  };
}

/** O provedor avisou que o limite do plano acabou: a conta fica sem uso até a hora indicada. */
export async function marcarLimiteDoPlano(c: pg.PoolClient, id: string, ate: Date | null): Promise<void> {
  await c.query(
    `update contas_de_ia set limite_do_plano_ate = $2, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa() and credencial = 'assinatura'`,
    [id, ate],
  );
}

/** Por que um modelo não pode ser usado agora (null: pode). O teto de gasto entra na M4-06. */
export async function modeloIndisponivel(
  c: pg.PoolClient,
  m: ModeloEscolhido,
  /** Para escolher o modelo do agente: estados passageiros (conta com erro, limite do plano) não impedem. */
  paraEscolher = false,
): Promise<string | null> {
  const r = await c.query<{ situacao: string; liberado: boolean; sumiu: boolean; no_limite: boolean }>(
    `select ct.situacao, mo.liberado, mo.sumiu, coalesce(ct.limite_do_plano_ate > now(), false) as no_limite
       from modelos_de_conta_de_ia mo join contas_de_ia ct on ct.id = mo.conta_id
      where mo.conta_id = $1 and mo.modelo = $2 and mo.empresa_id = empresa_ativa()`,
    [m.contaId, m.modelo],
  );
  const l = r.rows[0];
  if (!l) return "o modelo não existe mais na conta";
  if (!paraEscolher && l.situacao !== "ativa") return "a conta de IA está com erro";
  if (!paraEscolher && l.no_limite) return "o limite do plano de assinatura acabou por enquanto";
  if (!l.liberado) return "o modelo foi desligado";
  if (l.sumiu) return "o provedor não oferece mais o modelo";
  return null;
}

export async function escolherModelos(
  c: pg.PoolClient,
  agenteId: string,
  m: ModelosDoAgente | null,
): Promise<void> {
  await c.query(
    `update agentes set modelo_principal_conta_id = $2, modelo_principal = $3, modelo_reserva_conta_id = $4,
            modelo_reserva = $5, atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      agenteId,
      m?.principal.contaId ?? null,
      m?.principal.modelo ?? null,
      m?.reserva?.contaId ?? null,
      m?.reserva?.modelo ?? null,
    ],
  );
}
