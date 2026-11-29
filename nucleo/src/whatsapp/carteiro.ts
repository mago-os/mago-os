/**
 * Carteiro da Meta (M8-09, decisão 0059): as chamadas da Cloud API do WhatsApp que o Mago OS usa para a equipe, sem
 * biblioteca de terceiros. Texto sempre simples (o texto de um agente nunca vira formatação nem prévia de link).
 * Nos testes, o carteiroFalsoDaMeta guarda o que seria enviado, sem rede.
 *
 * O token nunca aparece no log: os erros levam só o tipo do envio e o código que a Meta devolveu.
 */
import { MAXIMO_DA_MENSAGEM_DO_WHATSAPP } from "@mago-os/contratos";

/** Um botão de resposta (a Meta aceita até 3, com até 20 letras). */
export interface BotaoDoWhatsapp {
  id: string;
  titulo: string;
}

/**
 * O que sai para a equipe pelo WhatsApp (M8-13, decisão 0062): pela Meta (o número do Mago OS) ou pela Evolution (o
 * número da empresa). Os ids devolvidos são os da mensagem no provedor.
 */
export interface CarteiroDaEquipe {
  /** Pela Meta: vale a janela de 24 horas e os modelos. Pela Evolution: não há janela, tudo vai como texto. */
  oficial: boolean;
  /** Texto simples. Devolve o id da mensagem. */
  enviarTexto(para: string, texto: string): Promise<string>;
  /** Texto com até 3 escolhas: botões pela Meta; pela Evolution, uma enquete com a resposta numerada de reserva. */
  enviarBotoes(para: string, texto: string, botoes: BotaoDoWhatsapp[]): Promise<string>;
  /** Mensagem por modelo aprovado (só pela Meta, fora da janela de 24 horas), em pt_BR. */
  enviarModelo(para: string, modelo: string, valores: string[]): Promise<string>;
}

export interface CarteiroDaMeta extends CarteiroDaEquipe {
  /** O número do Mago OS (só dígitos), para o link do wa.me. Vazio até a Meta responder (descobrirNumero). */
  numero: string;
  /** Pergunta à Meta o número do id configurado (ao subir a API). */
  descobrirNumero(): Promise<string>;
}

/** Erro de uma chamada à Meta, sem o token. foraDaJanela: a Meta recusou porque a janela de 24 horas fechou. */
export class ErroDaMeta extends Error {
  override name = "ErroDaMeta";
  readonly codigo: number | null;
  readonly foraDaJanela: boolean;
  constructor(tipo: string, status: number, codigo: number | null) {
    super(`Meta ${tipo}: ${status}${codigo ? ` (${codigo})` : ""}`);
    this.codigo = codigo;
    this.foraDaJanela = codigo === 131047;
  }
}

const VERSAO_DA_API = "v21.0";

export function carteiroDaMeta(c: { token: string; numeroId: string }): CarteiroDaMeta {
  const mandar = async (tipo: string, corpo: Record<string, unknown>): Promise<string> => {
    let r: Response;
    try {
      r = await fetch(
        `https://graph.facebook.com/${VERSAO_DA_API}/${encodeURIComponent(c.numeroId)}/messages`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
          body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...corpo }),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch {
      throw new ErroDaMeta(tipo, 0, null);
    }
    const json = (await r.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: { code?: number };
    } | null;
    if (!r.ok || !json?.messages?.[0]?.id) throw new ErroDaMeta(tipo, r.status, json?.error?.code ?? null);
    return json.messages[0].id;
  };
  const carteiro: CarteiroDaMeta = {
    oficial: true,
    numero: "",
    async descobrirNumero() {
      const r = await fetch(
        `https://graph.facebook.com/${VERSAO_DA_API}/${encodeURIComponent(c.numeroId)}?fields=display_phone_number`,
        { headers: { authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(15_000) },
      ).catch(() => null);
      if (!r?.ok) throw new ErroDaMeta("número", r?.status ?? 0, null);
      const json = (await r.json().catch(() => null)) as { display_phone_number?: string } | null;
      const numero = (json?.display_phone_number ?? "").replace(/\D/g, "");
      if (!/^[0-9]{8,15}$/.test(numero)) throw new ErroDaMeta("número", r.status, null);
      carteiro.numero = numero;
      return numero;
    },
    enviarTexto: (para, texto) =>
      mandar("texto", {
        to: para,
        type: "text",
        text: { body: texto.slice(0, MAXIMO_DA_MENSAGEM_DO_WHATSAPP), preview_url: false },
      }),
    enviarBotoes: (para, texto, botoes) =>
      mandar("botões", {
        to: para,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: texto.slice(0, 1024) },
          action: {
            buttons: botoes
              .slice(0, 3)
              .map((b) => ({ type: "reply", reply: { id: b.id, title: b.titulo.slice(0, 20) } })),
          },
        },
      }),
    enviarModelo: (para, modelo, valores) =>
      mandar("modelo", {
        to: para,
        type: "template",
        template: {
          name: modelo,
          language: { code: "pt_BR" },
          components: [
            { type: "body", parameters: valores.map((v) => ({ type: "text", text: v.slice(0, 1000) })) },
          ],
        },
      }),
  };
  return carteiro;
}

export interface EnvioFalsoDaMeta {
  para: string;
  id: string;
  texto?: string;
  botoes?: BotaoDoWhatsapp[];
  modelo?: { nome: string; valores: string[] };
}

export interface CarteiroFalsoDaMeta extends CarteiroDaMeta {
  enviados: EnvioFalsoDaMeta[];
  /** Os números com a janela fechada: texto e botões são recusados como a Meta faz (131047). */
  janelaFechada: Set<string>;
  foraDoAr: boolean;
}

export function carteiroFalsoDaMeta(numero = "15551536171"): CarteiroFalsoDaMeta {
  let n = 0;
  const falso: CarteiroFalsoDaMeta = {
    oficial: true,
    numero,
    async descobrirNumero() {
      return numero;
    },
    enviados: [],
    janelaFechada: new Set(),
    foraDoAr: false,
    async enviarTexto(para, texto) {
      if (falso.foraDoAr) throw new ErroDaMeta("texto", 0, null);
      if (falso.janelaFechada.has(para)) throw new ErroDaMeta("texto", 400, 131047);
      n += 1;
      falso.enviados.push({ para, id: `wamid.FALSO${n}`, texto });
      return `wamid.FALSO${n}`;
    },
    async enviarBotoes(para, texto, botoes) {
      if (falso.foraDoAr) throw new ErroDaMeta("botões", 0, null);
      if (falso.janelaFechada.has(para)) throw new ErroDaMeta("botões", 400, 131047);
      n += 1;
      falso.enviados.push({ para, id: `wamid.FALSO${n}`, texto, botoes });
      return `wamid.FALSO${n}`;
    },
    async enviarModelo(para, modelo, valores) {
      if (falso.foraDoAr) throw new ErroDaMeta("modelo", 0, null);
      n += 1;
      falso.enviados.push({ para, id: `wamid.FALSO${n}`, modelo: { nome: modelo, valores } });
      return `wamid.FALSO${n}`;
    },
  };
  return falso;
}

/** O que o carteiro da Evolution precisa do cliente da Evolution (M8-13): texto e enquete. */
export interface EnvioPelaEvolution {
  enviarTexto(instancia: string, para: string, texto: string): Promise<{ id: string }>;
  enviarEnquete(instancia: string, para: string, pergunta: string, opcoes: string[]): Promise<{ id: string }>;
}

/**
 * Carteiro pela Evolution, no número da empresa (M8-13): sem janela de 24 horas e sem modelo. As escolhas (Aprovar e
 * Recusar) vão como enquete, que o WhatsApp mostra em qualquer celular, depois do texto com a resposta numerada de
 * reserva; o id devolvido é o da enquete, para achar o pedido quando o voto chegar. "para" é o identificador do
 * WhatsApp (dígitos ou lid:...).
 */
export function carteiroDaEvolution(
  cliente: EnvioPelaEvolution,
  instancia: string,
  pergunta: string,
  reserva: (opcoes: readonly string[]) => string,
): CarteiroDaEquipe {
  const destino = (para: string) => (para.startsWith("lid:") ? `${para.slice(4)}@lid` : para);
  return {
    oficial: false,
    enviarTexto: async (para, texto) =>
      (await cliente.enviarTexto(instancia, destino(para), texto.slice(0, MAXIMO_DA_MENSAGEM_DO_WHATSAPP)))
        .id,
    async enviarBotoes(para, texto, botoes) {
      const opcoes = botoes.slice(0, 3).map((b) => b.titulo.slice(0, 100));
      await cliente.enviarTexto(
        instancia,
        destino(para),
        `${texto}\n\n${reserva(opcoes)}`.slice(0, MAXIMO_DA_MENSAGEM_DO_WHATSAPP),
      );
      return (await cliente.enviarEnquete(instancia, destino(para), pergunta, opcoes)).id;
    },
    async enviarModelo() {
      throw new Error("Pela Evolution não há modelo: a mensagem vai como texto.");
    },
  };
}
