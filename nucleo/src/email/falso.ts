/**
 * Um servidor de e-mail falso, em memória, para os testes (M13-06): cada caixa com a senha, a Caixa de entrada e os
 * Enviados, com os números (UID) como um servidor IMAP de verdade. Guarda o que foi enviado, para o teste conferir.
 */
import { ErroDeAutorizacao, ErroDoProvedorFora } from "../integracoes/provedores.ts";
import { type AcessoAoEmail, type ClienteDeEmail, EmailRecusado, type PastaDoEmail } from "./cliente.ts";

interface PastaFalsa {
  uidValidity: string;
  proximo: number;
  emails: { uid: number; fonte: Buffer }[];
}

interface CaixaFalsa {
  senha: string;
  entrada: PastaFalsa;
  enviados: PastaFalsa;
}

export interface EnvioFalso {
  usuario: string;
  de: string;
  para: string[];
  fonte: Buffer;
}

export interface ServidorDeEmailFalso {
  cliente: ClienteDeEmail;
  /** Cria a caixa (ou troca a senha). */
  criarCaixa(usuario: string, senha: string): void;
  /** Um e-mail chega à caixa. */
  chegar(usuario: string, fonte: string | Buffer, pasta?: PastaDoEmail): number;
  enviados: EnvioFalso[];
  /** O próximo envio (ou leitura) falha assim. */
  falhar: { proximo: "fora" | "senha" | "recusado" | null };
  /** Quantas leituras e quantas vezes a caixa foi mudada (o Mago OS não pode mudar nada além dos Enviados). */
  leituras: number;
  /** Zera a pasta com uma validade nova (como quando o servidor recria a pasta). */
  recriarPasta(usuario: string, pasta: PastaDoEmail): void;
  pasta(usuario: string, pasta: PastaDoEmail): PastaFalsa | undefined;
}

const novaPasta = (): PastaFalsa => ({
  uidValidity: String(Math.floor(Math.random() * 1_000_000) + 1),
  proximo: 1,
  emails: [],
});

export function servidorDeEmailFalso(): ServidorDeEmailFalso {
  const caixas = new Map<string, CaixaFalsa>();
  const s: ServidorDeEmailFalso = {
    enviados: [],
    falhar: { proximo: null },
    leituras: 0,
    criarCaixa(usuario, senha) {
      const atual = caixas.get(usuario.toLowerCase());
      if (atual) atual.senha = senha;
      else caixas.set(usuario.toLowerCase(), { senha, entrada: novaPasta(), enviados: novaPasta() });
    },
    chegar(usuario, fonte, pasta = "entrada") {
      const caixa = caixas.get(usuario.toLowerCase());
      if (!caixa) throw new Error(`Caixa falsa ${usuario} não existe.`);
      const p = caixa[pasta];
      const uid = p.proximo++;
      p.emails.push({ uid, fonte: Buffer.isBuffer(fonte) ? fonte : Buffer.from(fonte) });
      return uid;
    },
    recriarPasta(usuario, pasta) {
      const caixa = caixas.get(usuario.toLowerCase());
      if (caixa) caixa[pasta] = novaPasta();
    },
    pasta(usuario, pasta) {
      return caixas.get(usuario.toLowerCase())?.[pasta];
    },
    cliente: {
      async testar(acesso) {
        entrar(acesso);
      },
      async ler(acesso, pasta, desde, limite) {
        const caixa = entrar(acesso);
        s.leituras++;
        const p = caixa[pasta];
        if (desde === null)
          return { pasta: nome(pasta), uidValidity: p.uidValidity, proximoUid: p.proximo, emails: [] };
        const emails = p.emails.filter((e) => e.uid > desde).slice(0, limite);
        return { pasta: nome(pasta), uidValidity: p.uidValidity, proximoUid: p.proximo, emails };
      },
      async enviar(acesso, e) {
        const caixa = entrar(acesso);
        const falha = s.falhar.proximo;
        if (falha === "recusado") {
          s.falhar.proximo = null;
          throw new EmailRecusado("O servidor recusou o e-mail (550).");
        }
        s.enviados.push({ usuario: acesso.usuario, de: e.de, para: e.para, fonte: e.fonte });
        // Como o Gmail: o envio já guarda nos Enviados.
        if (acesso.smtpGuardaNosEnviados)
          caixa.enviados.emails.push({ uid: caixa.enviados.proximo++, fonte: e.fonte });
      },
      async guardarNosEnviados(acesso, fonte) {
        const caixa = entrar(acesso);
        caixa.enviados.emails.push({ uid: caixa.enviados.proximo++, fonte });
      },
    },
  };

  function nome(pasta: PastaDoEmail) {
    return pasta === "entrada" ? "INBOX" : "Enviados";
  }

  function entrar(acesso: AcessoAoEmail): CaixaFalsa {
    const falha = s.falhar.proximo;
    if (falha === "fora") {
      s.falhar.proximo = null;
      throw new ErroDoProvedorFora("O servidor de e-mail não respondeu.");
    }
    if (falha === "senha") {
      s.falhar.proximo = null;
      throw new ErroDeAutorizacao("A caixa recusou a senha ou a autorização.");
    }
    const caixa = caixas.get(acesso.usuario.toLowerCase());
    const senha = "senha" in acesso.entrada ? acesso.entrada.senha : `token:${acesso.entrada.token}`;
    if (!caixa || caixa.senha !== senha)
      throw new ErroDeAutorizacao("A caixa recusou a senha ou a autorização.");
    return caixa;
  }

  return s;
}
