/**
 * A camada do Google Agenda (M13-02, decisão 0153): o login (OAuth 2.0 com PKCE e acesso offline), a renovação do
 * token e a API da agenda, por `fetch`, sem biblioteca. O app do Google é o mesmo do login com Google (decisão 0152,
 * pergunta E): MAGO_GOOGLE_ID e MAGO_GOOGLE_SEGREDO.
 *
 * O token só existe decifrado dentro destas funções. Os erros levam só um texto curto: nunca a resposta crua do
 * Google, que pode repetir o pedido.
 */
import type { PermissaoDoProvedor } from "@mago-os/contratos";
import { PROVEDOR_GOOGLE_AGENDA } from "@mago-os/contratos";
import {
  type AgendaNoGoogle,
  type ApiDaAgenda,
  type EventoNoGoogle,
  type PaginaDeEventos,
  PontoDaLeituraVencido,
  RecusaDoGoogle,
} from "../agenda/api.ts";
import {
  type CamadaDoProvedor,
  type ConexaoFeita,
  type Credencial,
  ErroDeAutorizacao,
  ErroDoProvedorFora,
} from "../provedores.ts";

export const ESCOPO_EVENTOS = "https://www.googleapis.com/auth/calendar.events";
export const ESCOPO_LISTA_DE_AGENDAS = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const ESCOPOS = ["openid", "email", ESCOPO_EVENTOS, ESCOPO_LISTA_DE_AGENDAS];

export const PERMISSOES_DO_GOOGLE_AGENDA: PermissaoDoProvedor[] = [
  { id: ESCOPO_EVENTOS, texto: "Ver e mudar os eventos das agendas que você escolher" },
  { id: ESCOPO_LISTA_DE_AGENDAS, texto: "Ver a lista das suas agendas, para você escolher quais entram" },
  { id: "email", texto: "Saber qual conta do Google foi ligada" },
];

/**
 * As permissões que o Google devolve, com os nomes do nosso catálogo. Pedimos "email", mas o Google devolve
 * o nome longo (userinfo.email), e o "openid" só identifica a conta: sem isso a tela dizia que faltava a
 * permissão do e-mail (achado no primeiro uso com o Google de verdade, 30/12/2026).
 */
export function permissoesDoGoogle(scope: string | undefined): string[] {
  const nomes: Record<string, string> = {
    "https://www.googleapis.com/auth/userinfo.email": "email",
  };
  const lista = (scope ?? "")
    .split(" ")
    .filter((p) => p && p !== "openid")
    .map((p) => nomes[p] ?? p);
  return [...new Set(lista)];
}

export const LOGIN = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
export const REVOGAR = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";
const ESPERA_MS = 20_000;

/** Chama o Google: erro de rede, tempo esgotado, 429 e 5xx são "fora do ar"; 401 é a autorização. */
export async function chamar(url: string, init: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(ESPERA_MS) });
  } catch {
    throw new ErroDoProvedorFora("O Google não respondeu.");
  }
  if (r.status === 429 || r.status >= 500) throw new ErroDoProvedorFora(`O Google respondeu ${r.status}.`);
  if (r.status === 401) throw new ErroDeAutorizacao("O Google recusou a autorização. Reconecte a conta.");
  return r;
}

/** O motivo curto de uma recusa do Google (o "reason" do erro), sem o resto da resposta. */
async function motivo(r: Response): Promise<string> {
  try {
    const j = (await r.json()) as { error?: { errors?: { reason?: string }[]; status?: string } | string };
    if (typeof j.error === "string") return j.error;
    return j.error?.errors?.[0]?.reason ?? j.error?.status ?? `status ${r.status}`;
  } catch {
    return `status ${r.status}`;
  }
}

async function chamarApi(cred: Credencial, caminho: string, init: RequestInit = {}): Promise<Response> {
  const r = await chamar(`${API}${caminho}`, {
    ...init,
    headers: {
      authorization: `Bearer ${String(cred.acesso ?? "")}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
  if (r.status === 403) {
    const m = await motivo(r);
    if (m === "insufficientPermissions" || m === "PERMISSION_DENIED")
      throw new ErroDeAutorizacao("Faltou uma permissão da agenda. Reconecte a conta e marque todas.");
    if (/rate|quota/i.test(m)) throw new ErroDoProvedorFora("O Google pediu para esperar um pouco.");
    throw new RecusaDoGoogle(403, `O Google recusou: ${m}.`);
  }
  return r;
}

async function jsonOuRecusa<T>(r: Response): Promise<T> {
  if (!r.ok) throw new RecusaDoGoogle(r.status, `O Google recusou: ${await motivo(r)}.`);
  return (await r.json()) as T;
}

/** O e-mail da conta, do id_token que veio direto do Google (pela conexão segura, sem precisar conferir a assinatura). */
export function emailDoIdToken(idToken: unknown): string | null {
  if (typeof idToken !== "string") return null;
  const partes = idToken.split(".");
  try {
    const dados = JSON.parse(Buffer.from(partes[1] ?? "", "base64url").toString("utf8")) as {
      email?: string;
    };
    return dados.email ?? null;
  } catch {
    return null;
  }
}

interface RespostaDoToken {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
  error?: string;
}

export async function pedirToken(campos: Record<string, string>): Promise<RespostaDoToken> {
  const r = await chamar(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(campos).toString(),
  });
  const j = (await r.json().catch(() => ({}))) as RespostaDoToken;
  if (!r.ok || !j.access_token) {
    if (j.error === "invalid_grant") throw new ErroDeAutorizacao("O Google não aceitou mais a autorização.");
    throw new ErroDeAutorizacao(`O Google recusou o login (${j.error ?? r.status}).`);
  }
  return j;
}

export function apiDoGoogleAgenda(): ApiDaAgenda {
  const ag = (agenda: string) => `/calendars/${encodeURIComponent(agenda)}`;
  return {
    async listarAgendas(cred) {
      const agendas: AgendaNoGoogle[] = [];
      let pagina: string | undefined;
      for (let n = 0; n < 20; n++) {
        const q = new URLSearchParams({ maxResults: "250", showHidden: "false" });
        if (pagina) q.set("pageToken", pagina);
        const j = await jsonOuRecusa<{ items?: AgendaNoGoogle[]; nextPageToken?: string }>(
          await chamarApi(cred, `/users/me/calendarList?${q}`),
        );
        agendas.push(...(j.items ?? []));
        pagina = j.nextPageToken;
        if (!pagina) break;
      }
      return agendas;
    },
    async listarEventos(cred, agenda, p): Promise<PaginaDeEventos> {
      const q = new URLSearchParams({ maxResults: "250", showDeleted: p.ocorrencias ? "false" : "true" });
      if (p.ponto) q.set("syncToken", p.ponto);
      else {
        if (p.de) q.set("timeMin", p.de);
        if (p.ate) q.set("timeMax", p.ate);
      }
      if (p.ocorrencias) {
        q.set("singleEvents", "true");
        q.set("orderBy", "startTime");
      }
      if (p.pagina) q.set("pageToken", p.pagina);
      const r = await chamarApi(cred, `${ag(agenda)}/events?${q}`);
      if (r.status === 410) throw new PontoDaLeituraVencido();
      const j = await jsonOuRecusa<{
        items?: EventoNoGoogle[];
        nextPageToken?: string;
        nextSyncToken?: string;
      }>(r);
      return {
        itens: j.items ?? [],
        proximaPagina: j.nextPageToken ?? null,
        pontoDaLeitura: j.nextSyncToken ?? null,
      };
    },
    async buscar(cred, agenda, id) {
      const r = await chamarApi(cred, `${ag(agenda)}/events/${encodeURIComponent(id)}`);
      if (r.status === 404 || r.status === 410) return null;
      return jsonOuRecusa<EventoNoGoogle>(r);
    },
    async ocorrencias(cred, agenda, eventoId, de, ate) {
      const itens: EventoNoGoogle[] = [];
      let pagina: string | undefined;
      for (let n = 0; n < 20; n++) {
        const q = new URLSearchParams({ maxResults: "250", timeMin: de, timeMax: ate, showDeleted: "true" });
        if (pagina) q.set("pageToken", pagina);
        const j = await jsonOuRecusa<{ items?: EventoNoGoogle[]; nextPageToken?: string }>(
          await chamarApi(cred, `${ag(agenda)}/events/${encodeURIComponent(eventoId)}/instances?${q}`),
        );
        itens.push(...(j.items ?? []));
        pagina = j.nextPageToken;
        if (!pagina) break;
      }
      return itens;
    },
    async importar(cred, agenda, corpo) {
      return jsonOuRecusa<EventoNoGoogle>(
        await chamarApi(cred, `${ag(agenda)}/events/import`, { method: "POST", body: JSON.stringify(corpo) }),
      );
    },
    async mudar(cred, agenda, id, corpo) {
      return jsonOuRecusa<EventoNoGoogle>(
        await chamarApi(cred, `${ag(agenda)}/events/${encodeURIComponent(id)}?sendUpdates=none`, {
          method: "PATCH",
          body: JSON.stringify(corpo),
        }),
      );
    },
    async apagar(cred, agenda, id) {
      const r = await chamarApi(cred, `${ag(agenda)}/events/${encodeURIComponent(id)}?sendUpdates=none`, {
        method: "DELETE",
      });
      if (r.ok || r.status === 404 || r.status === 410) return;
      throw new RecusaDoGoogle(r.status, `O Google recusou: ${await motivo(r)}.`);
    },
    async vigiar(cred, agenda, canal) {
      // Direto, sem chamarApi: uma recusa aqui (permissão, domínio) não derruba a conexão; a leitura de 5 em 5
      // minutos continua valendo.
      const j = await jsonOuRecusa<{ resourceId?: string; expiration?: string }>(
        await chamar(`${API}${ag(agenda)}/events/watch`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${String(cred.acesso ?? "")}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            id: canal.id,
            type: "web_hook",
            address: canal.endereco,
            token: canal.segredo,
            params: { ttl: String(canal.segundos) },
          }),
        }),
      );
      if (!j.resourceId) throw new RecusaDoGoogle(502, "O Google não devolveu o canal.");
      const vence = Number(j.expiration);
      return {
        idDoRecurso: j.resourceId,
        venceEm: new Date(Number.isFinite(vence) && vence > 0 ? vence : Date.now() + canal.segundos * 1000),
      };
    },
    async pararDeVigiar(cred, canal) {
      const r = await chamar(`${API}/channels/stop`, {
        method: "POST",
        headers: { authorization: `Bearer ${String(cred.acesso ?? "")}`, "content-type": "application/json" },
        body: JSON.stringify({ id: canal.id, resourceId: canal.idDoRecurso }),
      });
      if (r.ok || r.status === 404) return;
      throw new RecusaDoGoogle(r.status, `O Google recusou: ${await motivo(r)}.`);
    },
  };
}

export interface CamadaDaAgenda extends CamadaDoProvedor {
  agenda: ApiDaAgenda;
}

/** O Google Agenda. Sem o app do Google configurado neste ambiente, aparece como indisponível. */
export function provedorGoogleAgenda(app: { id: string; segredo: string } | null): CamadaDaAgenda {
  const id = app?.id ?? "";
  const segredo = app?.segredo ?? "";
  return {
    id: PROVEDOR_GOOGLE_AGENDA,
    nome: "Google Agenda",
    descricao:
      "Os eventos das suas agendas do Google no Mago OS, e os do Mago OS no Google, nos dois sentidos.",
    tipos: ["pessoa"],
    formas: ["login"],
    permissoes: PERMISSOES_DO_GOOGLE_AGENDA,
    linkParaTirarOAcesso: "https://myaccount.google.com/connections",
    disponivel: app !== null,
    agenda: apiDoGoogleAgenda(),
    enderecoDeLogin({ estado, desafio, retorno }) {
      const u = new URL(LOGIN);
      u.searchParams.set("client_id", id);
      u.searchParams.set("redirect_uri", retorno);
      u.searchParams.set("response_type", "code");
      u.searchParams.set("scope", ESCOPOS.join(" "));
      u.searchParams.set("access_type", "offline");
      // Sempre a tela de permissão: é ela que devolve o token de renovação de novo (reconectar).
      u.searchParams.set("prompt", "consent select_account");
      u.searchParams.set("state", estado);
      u.searchParams.set("code_challenge", desafio);
      u.searchParams.set("code_challenge_method", "S256");
      return u.toString();
    },
    async trocarCodigo({ codigo, verificador, retorno }): Promise<ConexaoFeita> {
      const t = await pedirToken({
        grant_type: "authorization_code",
        code: codigo,
        code_verifier: verificador,
        client_id: id,
        client_secret: segredo,
        redirect_uri: retorno,
      });
      const permissoes = permissoesDoGoogle(t.scope);
      // A tela do Google deixa desmarcar cada permissão: sem a dos eventos, a agenda não funciona.
      if (!permissoes.includes(ESCOPO_EVENTOS) || !permissoes.includes(ESCOPO_LISTA_DE_AGENDAS))
        throw new ErroDeAutorizacao(
          "Faltou marcar as permissões da agenda na tela do Google. Tente de novo.",
        );
      if (!t.refresh_token)
        throw new ErroDeAutorizacao("O Google não devolveu o acesso contínuo. Tente de novo.");
      const conta = emailDoIdToken(t.id_token);
      if (!conta) throw new ErroDeAutorizacao("O Google não disse qual conta foi ligada.");
      return {
        credencial: {
          acesso: t.access_token,
          renovacao: t.refresh_token,
          venceEm: Date.now() + (t.expires_in ?? 3600) * 1000,
        },
        conta,
        permissoes,
      };
    },
    async renovar(cred) {
      if (typeof cred.venceEm === "number" && cred.venceEm > Date.now() + 120_000) return null;
      const t = await pedirToken({
        grant_type: "refresh_token",
        refresh_token: String(cred.renovacao ?? ""),
        client_id: id,
        client_secret: segredo,
      });
      return {
        ...cred,
        acesso: t.access_token,
        venceEm: Date.now() + (t.expires_in ?? 3600) * 1000,
        ...(t.refresh_token ? { renovacao: t.refresh_token } : {}),
      };
    },
    async testar(cred) {
      const r = await chamarApi(cred, "/users/me/calendarList?maxResults=1");
      if (!r.ok) throw new ErroDoProvedorFora(`O Google respondeu ${r.status}.`);
    },
    async revogar(cred) {
      const token = String(cred.renovacao ?? cred.acesso ?? "");
      const r = await chamar(REVOGAR, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }).toString(),
      });
      // 400 = o token já não valia (a pessoa tirou o acesso no Google): nada a cancelar.
      if (!r.ok && r.status !== 400) throw new ErroDoProvedorFora(`O Google respondeu ${r.status}.`);
    },
  };
}
