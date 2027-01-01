/**
 * Os três jeitos de conectar uma caixa de e-mail da empresa (M13-06, decisão 0157, pergunta A), como camadas das
 * integrações (decisão 0152):
 *
 * - email_workspace: o Google Workspace, pelo login com o app interno da própria empresa (XOAUTH2 no IMAP e no SMTP).
 *   App interno não passa pela verificação do Google.
 * - email_gmail: o @gmail.com, pela senha de app de 16 letras (pede a verificação em duas etapas ligada).
 * - email_outro: os outros provedores (Hostinger, Locaweb, Zoho...), por e-mail e senha, com o servidor preenchido
 *   quando o provedor é conhecido.
 *
 * A credencial leva o que é preciso para falar com a caixa; ela só existe decifrada durante o uso.
 */
import { resolveMx } from "node:dns/promises";
import type { PermissaoDoProvedor, ProvedorDeEmail, ServidorDeEmail } from "@mago-os/contratos";
import { chamar, emailDoIdToken, LOGIN, pedirToken, REVOGAR } from "../integracoes/provedores/google.ts";
import {
  type CamadaDoProvedor,
  type ConexaoFeita,
  type Credencial,
  type DadosDaSenha,
  ErroDeAutorizacao,
  ErroDoProvedorFora,
} from "../integracoes/provedores.ts";
import type { AcessoAoEmail, ClienteDeEmail } from "./cliente.ts";

export const ESCOPO_DO_GMAIL = "https://mail.google.com/";

const PERMISSOES_DA_CAIXA: PermissaoDoProvedor[] = [
  {
    id: "ler",
    texto: "Ler os e-mails que chegam e os enviados, a partir da conexão, sem mudar nada na caixa",
  },
  { id: "enviar", texto: "Enviar as respostas escritas no Mago OS" },
];
const PERMISSOES_DO_WORKSPACE: PermissaoDoProvedor[] = [
  {
    id: ESCOPO_DO_GMAIL,
    texto:
      "Ler os e-mails da caixa e enviar as respostas escritas no Mago OS (o Mago OS não apaga nem move nada)",
  },
  { id: "email", texto: "Saber qual caixa foi ligada" },
];

interface Servidores {
  provedor: string;
  imap: { servidor: string; porta: number };
  smtp: { servidor: string; porta: number };
  smtpGuardaNosEnviados?: boolean;
}

const GMAIL: Servidores = {
  provedor: "Google",
  imap: { servidor: "imap.gmail.com", porta: 993 },
  smtp: { servidor: "smtp.gmail.com", porta: 465 },
  smtpGuardaNosEnviados: true,
};

/** Os provedores conhecidos, pelo domínio do endereço ou pelo servidor de recebimento (MX) do domínio. */
const CONHECIDOS: { dominio?: RegExp; mx?: RegExp; servidores: Servidores }[] = [
  {
    mx: /hostinger\.com$/,
    servidores: {
      provedor: "Hostinger",
      imap: { servidor: "imap.hostinger.com", porta: 993 },
      smtp: { servidor: "smtp.hostinger.com", porta: 465 },
    },
  },
  {
    mx: /locaweb\.com\.br$/,
    servidores: {
      provedor: "Locaweb",
      imap: { servidor: "email-ssl.com.br", porta: 993 },
      smtp: { servidor: "email-ssl.com.br", porta: 465 },
    },
  },
  {
    mx: /zoho\.(com|eu|in)$/,
    servidores: {
      provedor: "Zoho",
      imap: { servidor: "imap.zoho.com", porta: 993 },
      smtp: { servidor: "smtp.zoho.com", porta: 465 },
    },
  },
  {
    mx: /titan\.email$/,
    servidores: {
      provedor: "Titan",
      imap: { servidor: "imap.titan.email", porta: 993 },
      smtp: { servidor: "smtp.titan.email", porta: 465 },
    },
  },
  {
    dominio: /^(yahoo\.com(\.br)?|ymail\.com)$/,
    servidores: {
      provedor: "Yahoo",
      imap: { servidor: "imap.mail.yahoo.com", porta: 993 },
      smtp: { servidor: "smtp.mail.yahoo.com", porta: 465 },
    },
  },
  {
    dominio: /^(icloud\.com|me\.com|mac\.com)$/,
    servidores: {
      provedor: "iCloud",
      imap: { servidor: "imap.mail.me.com", porta: 993 },
      smtp: { servidor: "smtp.mail.me.com", porta: 587 },
    },
  },
];

const DOMINIOS_DO_GMAIL = /^(gmail\.com|googlemail\.com)$/;
const MX_DO_GOOGLE = /(google\.com|googlemail\.com)$/;
const DOMINIOS_DA_MICROSOFT =
  /^(outlook\.com|hotmail\.com|live\.com|msn\.com|outlook\.com\.br|hotmail\.com\.br)$/;
const MX_DA_MICROSOFT = /(outlook\.com|protection\.outlook\.com)$/;

export type ResolverMx = (dominio: string) => Promise<string[]>;

const resolverMxDeVerdade: ResolverMx = async (dominio) => {
  try {
    const mx = await resolveMx(dominio);
    return mx.sort((a, b) => a.priority - b.priority).map((m) => m.exchange.toLowerCase());
  } catch {
    return [];
  }
};

/** Recusa com texto para a tela (ex.: a Microsoft, que entra na M13-09). */
export class RecusaDoEmail extends Error {}

/**
 * Descobre o jeito de conectar e os servidores pelo endereço (pergunta A): @gmail.com pede a senha de app; um domínio
 * no Google pede o app interno do Workspace; um provedor conhecido já vem preenchido; o resto, a pessoa preenche.
 */
export async function descobrirServidor(
  endereco: string,
  mx: ResolverMx = resolverMxDeVerdade,
): Promise<ServidorDeEmail> {
  const dominio = endereco.split("@")[1]?.toLowerCase() ?? "";
  if (DOMINIOS_DO_GMAIL.test(dominio))
    return { provedor: "Gmail", jeito: "email_gmail", imap: GMAIL.imap, smtp: GMAIL.smtp };
  if (DOMINIOS_DA_MICROSOFT.test(dominio))
    throw new RecusaDoEmail("As caixas da Microsoft (Outlook e Hotmail) entram numa próxima etapa.");
  const porDominio = CONHECIDOS.find((k) => k.dominio?.test(dominio));
  if (porDominio)
    return {
      provedor: porDominio.servidores.provedor,
      jeito: "email_outro",
      imap: porDominio.servidores.imap,
      smtp: porDominio.servidores.smtp,
    };
  const trocas = dominio ? await mx(dominio) : [];
  if (trocas.some((t) => MX_DO_GOOGLE.test(t)))
    return { provedor: "Google Workspace", jeito: "email_workspace", imap: GMAIL.imap, smtp: GMAIL.smtp };
  if (trocas.some((t) => MX_DA_MICROSOFT.test(t)))
    throw new RecusaDoEmail("As caixas do Microsoft 365 entram numa próxima etapa.");
  const porMx = CONHECIDOS.find((k) => k.mx && trocas.some((t) => k.mx?.test(t)));
  if (porMx)
    return {
      provedor: porMx.servidores.provedor,
      jeito: "email_outro",
      imap: porMx.servidores.imap,
      smtp: porMx.servidores.smtp,
    };
  return { provedor: null, jeito: "email_outro", imap: null, smtp: null };
}

/** Transforma a credencial guardada no acesso à caixa. */
export function acessoDaCredencial(cred: Credencial): AcessoAoEmail {
  const usuario = String(cred.usuario ?? "");
  if (typeof cred.acesso === "string")
    return {
      usuario,
      entrada: { token: cred.acesso },
      imap: GMAIL.imap,
      smtp: GMAIL.smtp,
      smtpGuardaNosEnviados: true,
    };
  const imap = cred.imap as AcessoAoEmail["imap"] | undefined;
  const smtp = cred.smtp as AcessoAoEmail["smtp"] | undefined;
  if (!imap || !smtp) throw new ErroDeAutorizacao("A conexão da caixa está incompleta. Reconecte.");
  return {
    usuario,
    entrada: { senha: String(cred.senha ?? "") },
    imap,
    smtp,
    smtpGuardaNosEnviados: cred.smtpGuarda === true,
  };
}

const enderecoValido = (conta: string) => /^[^@\s]{1,64}@[a-z0-9.-]{3,253}$/.test(conta);

export interface OpcoesDosProvedoresDeEmail {
  cliente: ClienteDeEmail;
  mx?: ResolverMx;
}

async function conectarComSenhaNaCaixa(
  o: OpcoesDosProvedoresDeEmail,
  jeito: "email_gmail" | "email_outro",
  d: DadosDaSenha,
): Promise<ConexaoFeita> {
  const conta = d.conta.trim().toLowerCase();
  if (!enderecoValido(conta)) throw new ErroDeAutorizacao("Informe o endereço de e-mail completo.");
  let servidores: Servidores;
  if (jeito === "email_gmail") {
    servidores = GMAIL;
  } else if (d.servidor) {
    servidores = {
      provedor: "",
      imap: { servidor: d.servidor, porta: d.porta ?? 993 },
      smtp: { servidor: d.servidorDeEnvio ?? d.servidor, porta: d.portaDeEnvio ?? 465 },
    };
  } else {
    const achado = await descobrirServidor(conta, o.mx).catch((erro: unknown) => {
      throw new ErroDeAutorizacao((erro as Error).message);
    });
    if (achado.jeito !== "email_outro" || !achado.imap || !achado.smtp)
      throw new ErroDeAutorizacao(
        achado.jeito === "email_outro"
          ? "Não conhecemos o servidor deste e-mail: preencha o servidor de recebimento (IMAP) e o de envio (SMTP)."
          : "Este endereço é do Google: use a opção do Google.",
      );
    servidores = { provedor: achado.provedor ?? "", imap: achado.imap, smtp: achado.smtp };
  }
  // A senha de app do Google tem 16 letras; a pessoa costuma colar com os espaços.
  const senha = jeito === "email_gmail" ? d.senha.replace(/\s+/g, "") : d.senha;
  const credencial: Credencial = {
    usuario: conta,
    senha,
    imap: servidores.imap,
    smtp: servidores.smtp,
    smtpGuarda: servidores.smtpGuardaNosEnviados === true,
  };
  await o.cliente.testar(acessoDaCredencial(credencial));
  return {
    credencial,
    conta,
    permissoes: PERMISSOES_DA_CAIXA.map((p) => p.id),
    configuracao: {
      servidor: servidores.imap.servidor,
      porta: servidores.imap.porta,
      servidorDeEnvio: servidores.smtp.servidor,
      portaDeEnvio: servidores.smtp.porta,
    },
  };
}

/** As três camadas do e-mail. */
export function provedoresDeEmail(o: OpcoesDosProvedoresDeEmail): CamadaDoProvedor[] {
  const testar = (cred: Credencial) => o.cliente.testar(acessoDaCredencial(cred));
  const gmail: CamadaDoProvedor = {
    id: "email_gmail",
    nome: "E-mail do Gmail",
    descricao: "Uma caixa @gmail.com da empresa em Conversas, pela senha de app do Google.",
    tipos: ["empresa"],
    formas: ["senha"],
    permissoes: PERMISSOES_DA_CAIXA,
    linkParaTirarOAcesso: "https://myaccount.google.com/apppasswords",
    disponivel: true,
    conectarComSenha: (d) => conectarComSenhaNaCaixa(o, "email_gmail", d),
    testar,
  };
  const outro: CamadaDoProvedor = {
    id: "email_outro",
    nome: "E-mail de outro provedor",
    descricao:
      "Uma caixa da empresa (Hostinger, Locaweb, Zoho e outros) em Conversas, com o e-mail e a senha.",
    tipos: ["empresa"],
    formas: ["senha"],
    permissoes: PERMISSOES_DA_CAIXA,
    linkParaTirarOAcesso: null,
    disponivel: true,
    conectarComSenha: (d) => conectarComSenhaNaCaixa(o, "email_outro", d),
    testar,
  };
  const workspace: CamadaDoProvedor = {
    id: "email_workspace",
    nome: "E-mail do Google Workspace",
    descricao:
      "Uma caixa do Google Workspace da empresa em Conversas, pelo app interno que o administrador cria.",
    tipos: ["empresa"],
    formas: ["login"],
    permissoes: PERMISSOES_DO_WORKSPACE,
    linkParaTirarOAcesso: "https://myaccount.google.com/connections",
    disponivel: true,
    appDaEmpresa: true,
    enderecoDeLogin({ estado, desafio, retorno, app }) {
      if (!app) throw new ErroDeAutorizacao("Falta o app da empresa.");
      const u = new URL(LOGIN);
      u.searchParams.set("client_id", app.id);
      u.searchParams.set("redirect_uri", retorno);
      u.searchParams.set("response_type", "code");
      u.searchParams.set("scope", ["openid", "email", ESCOPO_DO_GMAIL].join(" "));
      u.searchParams.set("access_type", "offline");
      u.searchParams.set("prompt", "consent select_account");
      u.searchParams.set("state", estado);
      u.searchParams.set("code_challenge", desafio);
      u.searchParams.set("code_challenge_method", "S256");
      return u.toString();
    },
    async trocarCodigo({ codigo, verificador, retorno, app }) {
      if (!app) throw new ErroDeAutorizacao("Falta o app da empresa.");
      const t = await pedirToken({
        grant_type: "authorization_code",
        code: codigo,
        code_verifier: verificador,
        client_id: app.id,
        client_secret: app.segredo,
        redirect_uri: retorno,
      });
      const escopos = (t.scope ?? "").split(" ");
      if (!escopos.includes(ESCOPO_DO_GMAIL))
        throw new ErroDeAutorizacao("Faltou marcar a permissão do Gmail na tela do Google. Tente de novo.");
      if (!t.refresh_token)
        throw new ErroDeAutorizacao("O Google não devolveu o acesso contínuo. Tente de novo.");
      const conta = emailDoIdToken(t.id_token)?.toLowerCase();
      if (!conta) throw new ErroDeAutorizacao("O Google não disse qual caixa foi ligada.");
      const credencial: Credencial = {
        usuario: conta,
        acesso: t.access_token,
        renovacao: t.refresh_token,
        venceEm: Date.now() + (t.expires_in ?? 3600) * 1000,
        // O app vai junto, cifrado, para renovar o token sem abrir a tabela dos apps.
        app: { id: app.id, segredo: app.segredo },
      };
      await o.cliente.testar(acessoDaCredencial(credencial));
      return { credencial, conta, permissoes: [ESCOPO_DO_GMAIL, "email"] };
    },
    async renovar(cred) {
      if (typeof cred.venceEm === "number" && cred.venceEm > Date.now() + 120_000) return null;
      const app = cred.app as { id?: string; segredo?: string } | undefined;
      const t = await pedirToken({
        grant_type: "refresh_token",
        refresh_token: String(cred.renovacao ?? ""),
        client_id: String(app?.id ?? ""),
        client_secret: String(app?.segredo ?? ""),
      });
      return {
        ...cred,
        acesso: t.access_token,
        venceEm: Date.now() + (t.expires_in ?? 3600) * 1000,
        ...(t.refresh_token ? { renovacao: t.refresh_token } : {}),
      };
    },
    testar,
    async revogar(cred) {
      const token = String(cred.renovacao ?? cred.acesso ?? "");
      const r = await chamar(REVOGAR, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }).toString(),
      });
      if (!r.ok && r.status !== 400) throw new ErroDoProvedorFora(`O Google respondeu ${r.status}.`);
    },
  };
  return [workspace, gmail, outro];
}

export const PROVEDORES_DE_EMAIL_IDS: readonly ProvedorDeEmail[] = [
  "email_workspace",
  "email_gmail",
  "email_outro",
];
export const ehProvedorDeEmail = (p: string): p is ProvedorDeEmail =>
  (PROVEDORES_DE_EMAIL_IDS as readonly string[]).includes(p);
