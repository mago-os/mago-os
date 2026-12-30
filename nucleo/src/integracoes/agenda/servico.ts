/**
 * As agendas do Google de cada pessoa (M13-02, decisão 0153, itens 1 a 3 e 13): quais entram, de que modo, qual é a
 * principal, e o trabalho da fila (ler as agendas na hora e enviar os eventos marcados).
 */
import {
  type AgendaDaConta,
  type AgendaLigada,
  type ModoDaAgenda,
  type PedidoDeAgenda,
  type PedidoDeMudancaDaAgenda,
  PROVEDOR_GOOGLE_AGENDA,
} from "@mago-os/contratos";
import type pg from "pg";
import { comEmpresa } from "../../empresa.ts";
import type { CamadaDaAgenda } from "../provedores/google.ts";
import { ErroDaIntegracao, type OpcoesDasIntegracoes, usarConexao } from "../servico.ts";
import type { AgendaNoGoogle } from "./api.ts";
import { enviarEvento } from "./enviar.ts";
import { lerAgenda } from "./sincronizar.ts";

interface LinhaDaLigada {
  id: string;
  conexao_id: string;
  conta: string;
  id_no_google: string;
  nome: string;
  cor: string | null;
  modo: ModoDaAgenda;
  principal: boolean;
  sincronizada_em: Date | null;
  erro: string | null;
}

const COLUNAS = `a.id, a.conexao_id, c.conta, a.id_no_google, a.nome, a.cor, a.modo, a.principal, a.sincronizada_em,
  a.erro`;

function paraAgenda(l: LinhaDaLigada): AgendaLigada {
  return {
    id: l.id,
    conexaoId: l.conexao_id,
    conta: l.conta,
    nome: l.nome,
    cor: l.cor,
    modo: l.modo,
    principal: l.principal,
    sincronizadaEm: l.sincronizada_em?.toISOString() ?? null,
    erro: l.erro,
  };
}

const cor = (x: string | undefined) => (x && /^#[0-9a-fA-F]{6}$/.test(x) ? x : null);
const podeEscrever = (a: AgendaNoGoogle) => a.accessRole === "owner" || a.accessRole === "writer";

/** As agendas ligadas da pessoa (todas as contas), a principal primeiro. */
export async function agendasDaPessoa(c: pg.PoolClient, pessoaId: string): Promise<AgendaLigada[]> {
  const r = await c.query<LinhaDaLigada>(
    `select ${COLUNAS} from agendas_ligadas a join conexoes c on c.id = a.conexao_id
      where a.empresa_id = empresa_ativa() and a.pessoa_id = $1
      order by a.principal desc, c.conta, a.nome`,
    [pessoaId],
  );
  return r.rows.map(paraAgenda);
}

/** A conexão do Google Agenda da pessoa (só a dona mexe nas agendas dela). */
async function conexaoDaPessoa(c: pg.PoolClient, conexaoId: string, pessoaId: string) {
  const r = await c.query<{ estado: string }>(
    `select estado from conexoes where id = $1 and empresa_id = empresa_ativa() and provedor = $2 and dona_id = $3
        and estado <> 'desligada'`,
    [conexaoId, PROVEDOR_GOOGLE_AGENDA, pessoaId],
  );
  const l = r.rows[0];
  if (!l) throw new ErroDaIntegracao("CONEXAO_NAO_ENCONTRADA", "Conta do Google não encontrada.", 404);
  return l;
}

async function listarNoGoogle(o: OpcoesDasIntegracoes, empresaId: string, conexaoId: string) {
  return usarConexao(o, empresaId, conexaoId, (cred, camada) =>
    (camada as CamadaDaAgenda).agenda.listarAgendas(cred),
  );
}

/** As agendas da conta do Google, ligadas ou não, para a pessoa escolher. Pergunta ao Google na hora. */
export async function agendasDaConta(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  pessoaId: string,
  conexaoId: string,
): Promise<AgendaDaConta[]> {
  await comEmpresa(o.poolApp, empresaId, (c) => conexaoDaPessoa(c, conexaoId, pessoaId));
  const doGoogle = await listarNoGoogle(o, empresaId, conexaoId);
  const ligadas = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<LinhaDaLigada>(
      `select ${COLUNAS} from agendas_ligadas a join conexoes c on c.id = a.conexao_id
        where a.empresa_id = empresa_ativa() and a.conexao_id = $1`,
      [conexaoId],
    );
    return new Map(r.rows.map((l) => [l.id_no_google, paraAgenda(l)]));
  });
  return doGoogle
    .map((a) => ({
      idNoGoogle: a.id,
      nome: a.summary.slice(0, 300) || a.id.slice(0, 300),
      cor: cor(a.backgroundColor),
      daConta: a.primary === true,
      podeEscrever: podeEscrever(a),
      ligada: ligadas.get(a.id) ?? null,
    }))
    .sort((x, y) => Number(y.daConta) - Number(x.daConta) || x.nome.localeCompare(y.nome));
}

/** Torna a agenda a principal da pessoa (a anterior deixa de ser). */
async function tornarPrincipal(c: pg.PoolClient, pessoaId: string, agendaId: string) {
  await c.query(
    "update agendas_ligadas set principal = false where empresa_id = empresa_ativa() and pessoa_id = $1 and principal and id <> $2",
    [pessoaId, agendaId],
  );
  await c.query(
    "update agendas_ligadas set principal = true where id = $1 and empresa_id = empresa_ativa()",
    [agendaId],
  );
}

/**
 * Liga uma agenda da conta. Sem principal ainda, a primeira completa em que a pessoa escreve vira a principal. A
 * leitura começa na próxima volta da fila (em até 1 minuto).
 */
export async function ligarAgenda(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  pessoaId: string,
  conexaoId: string,
  p: PedidoDeAgenda,
): Promise<AgendaLigada> {
  await comEmpresa(o.poolApp, empresaId, (c) => conexaoDaPessoa(c, conexaoId, pessoaId));
  const doGoogle = (await listarNoGoogle(o, empresaId, conexaoId)).find((a) => a.id === p.idNoGoogle);
  if (!doGoogle)
    throw new ErroDaIntegracao("AGENDA_NAO_ENCONTRADA", "Essa agenda não está nesta conta do Google.", 404);
  const escreve = podeEscrever(doGoogle);
  if (p.principal && !escreve)
    throw new ErroDaIntegracao(
      "AGENDA_SO_LEITURA",
      "Você só pode ler essa agenda: ela não pode ser a principal.",
    );
  return comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{ id: string }>(
      `insert into agendas_ligadas (empresa_id, conexao_id, pessoa_id, id_no_google, nome, cor, fuso, modo, pode_escrever)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (conexao_id, id_no_google) do update set nome = excluded.nome, cor = excluded.cor
       returning id`,
      [
        conexaoId,
        pessoaId,
        doGoogle.id,
        doGoogle.summary.slice(0, 300) || doGoogle.id.slice(0, 300),
        cor(doGoogle.backgroundColor),
        doGoogle.timeZone ?? "UTC",
        p.modo,
        escreve,
      ],
    );
    const id = (r.rows[0] as { id: string }).id;
    const temPrincipal = await c.query(
      "select 1 from agendas_ligadas where empresa_id = empresa_ativa() and pessoa_id = $1 and principal",
      [pessoaId],
    );
    if (p.principal || (!temPrincipal.rowCount && p.modo === "completa" && escreve))
      await tornarPrincipal(c, pessoaId, id);
    return (await agendasDaPessoa(c, pessoaId)).find((a) => a.id === id) as AgendaLigada;
  });
}

async function agendaDaPessoa(c: pg.PoolClient, agendaId: string, pessoaId: string) {
  const r = await c.query<{ modo: ModoDaAgenda; pode_escrever: boolean; principal: boolean }>(
    "select modo, pode_escrever, principal from agendas_ligadas where id = $1 and empresa_id = empresa_ativa() and pessoa_id = $2",
    [agendaId, pessoaId],
  );
  const l = r.rows[0];
  if (!l) throw new ErroDaIntegracao("AGENDA_NAO_ENCONTRADA", "Agenda não encontrada.", 404);
  return l;
}

/**
 * Muda o modo (o que já veio sai, e a agenda é lida de novo do jeito novo) ou torna principal.
 */
export async function mudarAgenda(
  c: pg.PoolClient,
  pessoaId: string,
  agendaId: string,
  p: PedidoDeMudancaDaAgenda,
): Promise<AgendaLigada> {
  const atual = await agendaDaPessoa(c, agendaId, pessoaId);
  const modo = p.modo ?? atual.modo;
  if (p.principal && (modo !== "completa" || !atual.pode_escrever))
    throw new ErroDaIntegracao("PRINCIPAL_INVALIDA", "A agenda principal precisa ser completa e sua.");
  if (modo !== atual.modo) {
    if (atual.principal && modo === "so_ocupado")
      throw new ErroDaIntegracao(
        "PRINCIPAL_INVALIDA",
        "Escolha outra agenda principal antes de deixar esta só ocupado.",
      );
    await c.query("delete from eventos where empresa_id = empresa_ativa() and agenda_de_origem_id = $1", [
      agendaId,
    ]);
    await c.query("delete from eventos_no_google where empresa_id = empresa_ativa() and agenda_id = $1", [
      agendaId,
    ]);
    await c.query("delete from horarios_ocupados where empresa_id = empresa_ativa() and agenda_id = $1", [
      agendaId,
    ]);
    await c.query(
      `update agendas_ligadas set modo = $2, ponto_da_leitura = null, proxima_em = now(), sincronizada_em = null, erro = null
        where id = $1`,
      [agendaId, modo],
    );
  }
  if (p.principal) await tornarPrincipal(c, pessoaId, agendaId);
  return (await agendasDaPessoa(c, pessoaId)).find((a) => a.id === agendaId) as AgendaLigada;
}

/** Tira a agenda: os eventos que vieram dela e os horários ocupados saem do Mago OS (os do Mago OS ficam). */
export async function tirarAgenda(c: pg.PoolClient, pessoaId: string, agendaId: string): Promise<void> {
  const atual = await agendaDaPessoa(c, agendaId, pessoaId);
  await c.query("delete from agendas_ligadas where id = $1 and empresa_id = empresa_ativa()", [agendaId]);
  if (atual.principal) {
    // Outra completa em que a pessoa escreve vira a principal, se houver.
    const outra = await c.query<{ id: string }>(
      `select id from agendas_ligadas where empresa_id = empresa_ativa() and pessoa_id = $1 and modo = 'completa'
          and pode_escrever order by ligada_em limit 1`,
      [pessoaId],
    );
    if (outra.rows[0]) await tornarPrincipal(c, pessoaId, outra.rows[0].id);
  }
}

/**
 * Logo depois de ligar uma conta do Google: a agenda principal da conta entra, completa (decisão 0153, item 2). Sem
 * agenda principal ainda, ela vira a principal.
 */
export async function ligarAgendaDaConta(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  conexaoId: string,
): Promise<void> {
  const dona = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{ dona_id: string; ja: boolean }>(
      `select c.dona_id, exists (select 1 from agendas_ligadas a where a.conexao_id = c.id) as ja
         from conexoes c where c.id = $1 and c.provedor = $2 and c.dona_id is not null`,
      [conexaoId, PROVEDOR_GOOGLE_AGENDA],
    );
    return r.rows[0] ?? null;
  });
  if (!dona || dona.ja) return;
  const daConta = (await listarNoGoogle(o, empresaId, conexaoId)).find((a) => a.primary);
  if (!daConta) return;
  await ligarAgenda(o, empresaId, dona.dona_id, conexaoId, { idNoGoogle: daConta.id, modo: "completa" });
}

/** O que depende de uma conta do Google (para o aviso de quem saiu da empresa): as agendas ligadas. */
export async function agendasQueDependem(c: pg.PoolClient, conexaoId: string): Promise<string[]> {
  const r = await c.query<{ nome: string }>(
    "select nome from agendas_ligadas where empresa_id = empresa_ativa() and conexao_id = $1 order by nome",
    [conexaoId],
  );
  return r.rows.map((l) => `a agenda ${l.nome}`);
}

/**
 * O trabalho de cada minuto: lê as agendas que chegaram na hora e envia os eventos marcados, em cada empresa.
 * Devolve quanto trabalho fez.
 */
export async function cuidarDasAgendas(o: OpcoesDasIntegracoes): Promise<number> {
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_agendas_a_cuidar()",
  );
  let n = 0;
  for (const { empresa_id: empresaId } of empresas.rows) {
    const { agendas, eventos } = await comEmpresa(o.poolApp, empresaId, async (c) => {
      const a = await c.query<{ id: string }>(
        `select a.id from agendas_ligadas a join conexoes c on c.id = a.conexao_id and c.estado = 'funcionando'
          where a.empresa_id = empresa_ativa() and a.proxima_em <= now() order by a.proxima_em limit 50`,
      );
      const e = await c.query<{ evento_id: string }>(
        "select evento_id from eventos_a_enviar where empresa_id = empresa_ativa() order by desde limit 200",
      );
      return { agendas: a.rows.map((x) => x.id), eventos: e.rows.map((x) => x.evento_id) };
    });
    // Primeiro o que mudou no Mago OS (para a leitura achar o Google já com a mudança), depois a leitura.
    for (const id of eventos) if (await enviarEvento(o, empresaId, id)) n += 1;
    for (const id of agendas) if (await lerAgenda(o, empresaId, id)) n += 1;
  }
  return n;
}
