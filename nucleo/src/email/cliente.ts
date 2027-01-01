/**
 * A conversa com o servidor de e-mail (M13-06, decisão 0157): ler uma pasta pelo IMAP a partir de um número (UID),
 * enviar pelo SMTP e guardar o que saiu nos Enviados. É a única parte do núcleo que fala com o servidor; a versão
 * falsa (`falso.ts`) serve aos testes.
 *
 * O Mago OS só lê: não marca como lido, não move e não apaga nada na caixa (pergunta C). Por isso a leitura abre a
 * pasta só para ler (EXAMINE) e busca o e-mail inteiro sem mexer na marca de lido (BODY.PEEK).
 */
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { ErroDeAutorizacao, ErroDoProvedorFora } from "../integracoes/provedores.ts";

/** Como entrar no servidor: a senha (de app ou do provedor) ou o token do Google (XOAUTH2). */
export type Entrada = { senha: string } | { token: string };

/** Os dados para falar com uma caixa. Nada disto é registrado. */
export interface AcessoAoEmail {
  usuario: string;
  entrada: Entrada;
  imap: { servidor: string; porta: number };
  smtp: { servidor: string; porta: number };
  /** O servidor SMTP já guarda o que sai nos Enviados (o Gmail faz isso): não precisa do APPEND. */
  smtpGuardaNosEnviados: boolean;
}

export type PastaDoEmail = "entrada" | "enviados";

export interface EmailBruto {
  uid: number;
  /** O e-mail inteiro, como está no servidor. */
  fonte: Buffer;
}

export interface Leitura {
  /** O nome da pasta no servidor (ex.: INBOX, [Gmail]/Enviados). Nulo: a caixa não tem essa pasta. */
  pasta: string | null;
  uidValidity: string | null;
  /** O próximo número que o servidor vai dar: a leitura da primeira vez começa dele (só o que chegar depois). */
  proximoUid: number;
  emails: EmailBruto[];
}

export interface ClienteDeEmail {
  /** Entra e sai, para conferir a senha ou o token. */
  testar(acesso: AcessoAoEmail): Promise<void>;
  /**
   * Lê os e-mails da pasta depois do número `desde` (até `limite`). Com `desde` nulo, não lê nada: só devolve onde a
   * pasta está, para começar do momento da conexão.
   */
  ler(acesso: AcessoAoEmail, pasta: PastaDoEmail, desde: number | null, limite: number): Promise<Leitura>;
  /** Envia o e-mail pronto. Os destinatários vão à parte (o envelope), para o Cco não aparecer no cabeçalho. */
  enviar(acesso: AcessoAoEmail, e: { de: string; para: string[]; fonte: Buffer }): Promise<void>;
  /** Guarda o e-mail enviado na pasta Enviados, marcado como lido. */
  guardarNosEnviados(acesso: AcessoAoEmail, fonte: Buffer): Promise<void>;
}

const SEGUNDOS_DE_ESPERA = 30;

/** Traduz o erro do servidor: senha recusada vira ErroDeAutorizacao; o resto, provedor fora. Nunca leva a senha. */
export function erroDoServidor(erro: unknown): Error {
  const e = erro as {
    authenticationFailed?: boolean;
    responseCode?: number;
    code?: string;
    serverResponseCode?: string;
  };
  const texto = erro instanceof Error ? erro.message : "";
  if (
    e.authenticationFailed ||
    e.code === "EAUTH" ||
    e.serverResponseCode === "AUTHENTICATIONFAILED" ||
    e.responseCode === 535 ||
    /authentication|invalid credentials|username and password not accepted|login failed/i.test(texto)
  )
    return new ErroDeAutorizacao("A caixa recusou a senha ou a autorização.");
  return new ErroDoProvedorFora("O servidor de e-mail não respondeu.");
}

function imapDe(acesso: AcessoAoEmail): ImapFlow {
  return new ImapFlow({
    host: acesso.imap.servidor,
    port: acesso.imap.porta,
    secure: acesso.imap.porta === 993,
    auth:
      "token" in acesso.entrada
        ? { user: acesso.usuario, accessToken: acesso.entrada.token }
        : { user: acesso.usuario, pass: acesso.entrada.senha },
    logger: false,
    disableAutoIdle: true,
    // Os tempos de espera (não ficam no tipo): a leitura não pode prender a fila.
    ...({
      connectionTimeout: SEGUNDOS_DE_ESPERA * 1000,
      greetingTimeout: SEGUNDOS_DE_ESPERA * 1000,
      socketTimeout: SEGUNDOS_DE_ESPERA * 2000,
    } as object),
  });
}

async function comImap<T>(acesso: AcessoAoEmail, trabalho: (imap: ImapFlow) => Promise<T>): Promise<T> {
  const imap = imapDe(acesso);
  // Um erro da conexão depois de entrar não pode derrubar o processo.
  imap.on("error", () => {});
  try {
    await imap.connect();
  } catch (erro) {
    throw erroDoServidor(erro);
  }
  try {
    return await trabalho(imap);
  } catch (erro) {
    if (erro instanceof ErroDeAutorizacao || erro instanceof ErroDoProvedorFora) throw erro;
    throw erroDoServidor(erro);
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}

/** A pasta de cada tipo: a Caixa de entrada é sempre INBOX; os Enviados, a marcada \Sent (o nome muda por idioma). */
async function nomeDaPasta(imap: ImapFlow, pasta: PastaDoEmail): Promise<string | null> {
  if (pasta === "entrada") return "INBOX";
  const pastas = await imap.list();
  const enviados = pastas.find((p) => p.specialUse === "\\Sent");
  return enviados?.path ?? null;
}

function transporteDe(acesso: AcessoAoEmail) {
  return nodemailer.createTransport({
    host: acesso.smtp.servidor,
    port: acesso.smtp.porta,
    secure: acesso.smtp.porta === 465,
    requireTLS: acesso.smtp.porta !== 465,
    auth:
      "token" in acesso.entrada
        ? { type: "OAuth2", user: acesso.usuario, accessToken: acesso.entrada.token }
        : { user: acesso.usuario, pass: acesso.entrada.senha },
    connectionTimeout: SEGUNDOS_DE_ESPERA * 1000,
    greetingTimeout: SEGUNDOS_DE_ESPERA * 1000,
    socketTimeout: SEGUNDOS_DE_ESPERA * 2000,
    logger: false,
  });
}

/** O cliente de verdade: IMAP pelo imapflow e SMTP pelo nodemailer. */
export function clienteDeEmail(): ClienteDeEmail {
  return {
    async testar(acesso) {
      await comImap(acesso, async () => undefined);
      const t = transporteDe(acesso);
      try {
        await t.verify();
      } catch (erro) {
        throw erroDoServidor(erro);
      } finally {
        t.close();
      }
    },

    ler(acesso, pasta, desde, limite) {
      return comImap(acesso, async (imap) => {
        const nome = await nomeDaPasta(imap, pasta);
        if (!nome) return { pasta: null, uidValidity: null, proximoUid: 0, emails: [] };
        // readOnly abre com EXAMINE: nada na caixa muda (pergunta C).
        const trava = await imap.getMailboxLock(nome, { readOnly: true });
        try {
          const caixa = imap.mailbox;
          if (!caixa) throw new ErroDoProvedorFora("A pasta não abriu.");
          const uidValidity = caixa.uidValidity.toString();
          const proximoUid = caixa.uidNext;
          if (desde === null || proximoUid <= desde + 1)
            return { pasta: nome, uidValidity, proximoUid, emails: [] };
          const emails: EmailBruto[] = [];
          for await (const m of imap.fetch(`${desde + 1}:*`, { uid: true, source: true }, { uid: true })) {
            // O "*" do IMAP devolve o último e-mail mesmo quando ele é anterior ao pedido.
            if (m.uid <= desde || !m.source) continue;
            emails.push({ uid: m.uid, fonte: m.source });
            if (emails.length >= limite) break;
          }
          emails.sort((a, b) => a.uid - b.uid);
          return { pasta: nome, uidValidity, proximoUid, emails };
        } finally {
          trava.release();
        }
      });
    },

    async enviar(acesso, e) {
      const t = transporteDe(acesso);
      try {
        await t.sendMail({ envelope: { from: e.de, to: e.para }, raw: e.fonte });
      } catch (erro) {
        const r = erroDoServidor(erro);
        // Destinatário recusado (5xx que não é de senha): não adianta tentar de novo.
        const codigo = (erro as { responseCode?: number }).responseCode;
        if (!(r instanceof ErroDeAutorizacao) && codigo && codigo >= 500 && codigo < 600)
          throw new EmailRecusado(`O servidor recusou o e-mail (${codigo}).`);
        throw r;
      } finally {
        t.close();
      }
    },

    guardarNosEnviados(acesso, fonte) {
      return comImap(acesso, async (imap) => {
        const nome = await nomeDaPasta(imap, "enviados");
        if (nome) await imap.append(nome, fonte, ["\\Seen"]);
      });
    },
  };
}

/** O servidor recusou o e-mail de vez (ex.: destinatário que não existe): falha sem tentar de novo. */
export class EmailRecusado extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "EmailRecusado";
  }
}
