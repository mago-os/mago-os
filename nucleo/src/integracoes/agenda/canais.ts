/**
 * A volta rápida do Google (M13-05, decisão 0156, item 10). Para cada agenda completa, o Mago OS pede ao Google o aviso
 * de mudança (events.watch). O aviso chega sem login em /publico/google/agenda, só com o id do canal e o segredo, e
 * põe a agenda para ser lida na hora. Os canais vencem em até 7 dias e são renovados um dia antes. A leitura de 5 em 5
 * minutos continua, como garantia: se o Google recusar o canal, nada para.
 *
 * Também aqui: ler na hora as agendas de algumas pessoas, para a marcação pelo link conferir o Google antes de
 * confirmar (item 7).
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { comEmpresa } from "../../empresa.ts";
import type { CamadaDaAgenda } from "../provedores/google.ts";
import { type OpcoesDasIntegracoes, usarConexao } from "../servico.ts";
import { lerAgenda } from "./sincronizar.ts";

/** O canal dura 7 dias (o máximo do Google) e é renovado quando falta menos de 1. */
export const SEGUNDOS_DO_CANAL = 7 * 24 * 60 * 60;
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

export interface OpcoesDosCanais extends OpcoesDasIntegracoes {
  /** O endereço público da API (https), para onde o Google manda o aviso. Sem https, os canais ficam desligados. */
  urlPublica: string;
}

/** O endereço que o Google chama. */
export const CAMINHO_DO_AVISO_DO_GOOGLE = "/publico/google/agenda";

interface AgendaParaVigiar {
  id: string;
  conexao_id: string;
  id_no_google: string;
}

/** Abre os canais que faltam, renova os que vencem em menos de 1 dia e apaga os vencidos. Devolve quantos abriu. */
export async function cuidarDosCanais(o: OpcoesDosCanais): Promise<number> {
  if (!o.urlPublica.startsWith("https://")) return 0;
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_canais_do_google_a_cuidar()",
  );
  let abertos = 0;
  for (const { empresa_id: empresaId } of empresas.rows) {
    const { agendas, vencidos } = await comEmpresa(o.poolApp, empresaId, async (c) => {
      const v = await c.query<{ id: string }>(
        "delete from canais_do_google where empresa_id = empresa_ativa() and vence_em <= now() returning id",
      );
      const a = await c.query<AgendaParaVigiar>(
        `select a.id, a.conexao_id, a.id_no_google from agendas_ligadas a
           join conexoes x on x.id = a.conexao_id and x.estado = 'funcionando'
          where a.empresa_id = empresa_ativa() and a.modo = 'completa'
            and not exists (select 1 from canais_do_google g
                             where g.agenda_id = a.id and g.vence_em > now() + interval '1 day')
          order by a.id limit 50`,
      );
      return { agendas: a.rows, vencidos: v.rowCount ?? 0 };
    });
    if (vencidos > 0) o.log.info({ evento: "agenda_google.canais_vencidos", vencidos }, "Agenda do Google");
    for (const a of agendas) if (await abrirCanal(o, empresaId, a)) abertos++;
  }
  return abertos;
}

async function abrirCanal(o: OpcoesDosCanais, empresaId: string, a: AgendaParaVigiar): Promise<boolean> {
  const id = randomUUID();
  const segredo = randomBytes(32).toString("base64url");
  try {
    const feito = await usarConexao(o, empresaId, a.conexao_id, (cred, camada) =>
      (camada as CamadaDaAgenda).agenda.vigiar(cred, a.id_no_google, {
        id,
        segredo,
        endereco: `${o.urlPublica}${CAMINHO_DO_AVISO_DO_GOOGLE}`,
        segundos: SEGUNDOS_DO_CANAL,
      }),
    );
    const antigos = await comEmpresa(o.poolApp, empresaId, async (c) => {
      await c.query(
        `insert into canais_do_google (id, empresa_id, agenda_id, id_do_recurso, segredo_hash, vence_em)
         values ($1, empresa_ativa(), $2, $3, $4, $5)`,
        [id, a.id, feito.idDoRecurso, sha256(segredo), feito.venceEm],
      );
      const r = await c.query<{ id: string; id_do_recurso: string }>(
        "delete from canais_do_google where empresa_id = empresa_ativa() and agenda_id = $1 and id <> $2 returning id, id_do_recurso",
        [a.id, id],
      );
      return r.rows;
    });
    // O canal antigo para de avisar (sem ele, o Google mandaria o aviso em dobro até vencer).
    for (const v of antigos)
      await usarConexao(o, empresaId, a.conexao_id, (cred, camada) =>
        (camada as CamadaDaAgenda).agenda.pararDeVigiar(cred, { id: v.id, idDoRecurso: v.id_do_recurso }),
      ).catch(() => undefined);
    return true;
  } catch (erro) {
    // Sem o canal, a leitura de 5 em 5 minutos continua. Tenta de novo na próxima hora.
    o.log.info(
      {
        evento: "agenda_google.canal_recusado",
        agendaId: a.id,
        erro: (erro as Error).message?.slice(0, 200),
      },
      "Agenda do Google",
    );
    return false;
  }
}

/** O aviso do Google: confere o segredo do canal e põe a agenda para ler na hora. Responde sempre rápido. */
export function registrarAvisoDoGoogle(app: FastifyInstance, o: OpcoesDasIntegracoes): void {
  app.post(CAMINHO_DO_AVISO_DO_GOOGLE, { bodyLimit: 1024 }, async (pedido, resposta) => {
    const canal = String(pedido.headers["x-goog-channel-id"] ?? "");
    const segredo = String(pedido.headers["x-goog-channel-token"] ?? "");
    const estado = String(pedido.headers["x-goog-resource-state"] ?? "");
    if (!/^[0-9a-f-]{36}$/.test(canal) || !segredo) return resposta.code(204).send();
    const r = await o.poolApp.query<{ empresa_id: string; agenda_id: string; segredo_hash: string }>(
      "select empresa_id, agenda_id, segredo_hash from agenda_do_canal_do_google($1)",
      [canal],
    );
    const l = r.rows[0];
    if (!l) return resposta.code(204).send();
    const certo = Buffer.from(l.segredo_hash);
    const veio = Buffer.from(sha256(segredo));
    if (certo.length !== veio.length || !timingSafeEqual(certo, veio)) return resposta.code(204).send();
    // "sync" é só o Google dizendo que o canal abriu.
    if (estado !== "sync") {
      await comEmpresa(o.poolApp, l.empresa_id, (c) =>
        c.query(
          "update agendas_ligadas set proxima_em = now() where id = $1 and empresa_id = empresa_ativa()",
          [l.agenda_id],
        ),
      );
      void lerAgenda(o, l.empresa_id, l.agenda_id).catch(() => undefined);
    }
    return resposta.code(204).send();
  });
}

/**
 * Lê na hora as agendas do Google das pessoas (até 4 segundos), para a marcação pelo link conferir o que acabou de
 * mudar lá. O que não respondeu a tempo fica para a leitura normal.
 */
export async function lerAgendasDasPessoas(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  pessoas: string[],
  esperaEmMs = 4000,
): Promise<void> {
  if (pessoas.length === 0) return;
  const agendas = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{ id: string }>(
      `select a.id from agendas_ligadas a join conexoes x on x.id = a.conexao_id and x.estado = 'funcionando'
        where a.empresa_id = empresa_ativa() and a.pessoa_id = any($1::uuid[])`,
      [pessoas],
    );
    return r.rows.map((x) => x.id);
  });
  if (agendas.length === 0) return;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(agendas.map((id) => lerAgenda(o, empresaId, id))),
    new Promise((pronto) => {
      relogio = setTimeout(pronto, esperaEmMs);
    }),
  ]);
  if (relogio) clearTimeout(relogio);
}
