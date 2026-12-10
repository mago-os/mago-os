/**
 * A linha da conversa aberta na caixa (ajuste da M8-04, decisão 0066): as mensagens em grupos de quem falou em seguida,
 * o separador de cada dia e os acontecimentos da conversa (passou para a equipe, gestor avisado, resolvida) como linhas
 * discretas no meio. Sem React, para ser testada sozinha.
 */
import type { ConversaComContato, MensagemDaConversa, MotivoDaPassagem } from "@mago-os/contratos";

/** De que lado e em que tom a mensagem aparece. */
export type Lado = "contato" | "equipe" | "agente" | "automatica" | "nota";

export type Acontecimento = "passagem" | "gestor" | "resolvida";

export type ItemDaLinha =
  | { tipo: "dia"; chave: string; rotulo: string }
  | { tipo: "acontecimento"; chave: string; qual: Acontecimento; em: string; texto: string }
  | { tipo: "grupo"; chave: string; lado: Lado; em: string; mensagens: MensagemDaConversa[] };

/** Duas mensagens seguidas do mesmo autor, com até 5 minutos entre elas, ficam no mesmo grupo. */
export const MINUTOS_DO_GRUPO = 5;

/** Por que o agente passou a conversa (M8-06), como a equipe lê. */
export const MOTIVOS_DA_PASSAGEM: Record<MotivoDaPassagem, string> = {
  pediu_pessoa: "o cliente pediu uma pessoa",
  irritado: "o cliente parece irritado",
  repetiu: "o cliente repetiu a pergunta",
  em_circulos: "a conversa não andava",
  nao_soube: "o agente não soube responder",
  assunto_do_canal: "o assunto vai sempre para uma pessoa",
  lead_qualificado: "o lead está pronto para o vendedor",
  acima_do_valor_maximo: "o negócio passou do valor máximo da venda sem humano",
};

export function ladoDa(m: MensagemDaConversa): Lado {
  if (m.direcao === "interna") return "nota";
  if (m.direcao === "chegou") return "contato";
  if (m.autor === "agente") return "agente";
  if (m.autor === "sistema") return "automatica";
  return "equipe";
}

/** Quem escreveu, para saber se a próxima mensagem continua o mesmo grupo. */
function autoria(m: MensagemDaConversa): string {
  return [ladoDa(m), m.autor, m.autorPessoaId ?? "", m.autorAgenteId ?? "", m.peloCelular ? "c" : ""].join(
    "|",
  );
}

const diaDe = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** "Hoje", "Ontem" ou a data por extenso (com o ano só quando não é o ano corrente). */
export function rotuloDoDia(iso: string, agora: Date = new Date()): string {
  const d = new Date(iso);
  const ontem = new Date(agora);
  ontem.setDate(agora.getDate() - 1);
  if (diaDe(iso) === diaDe(agora.toISOString())) return "Hoje";
  if (diaDe(iso) === diaDe(ontem.toISOString())) return "Ontem";
  return d.toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    ...(d.getFullYear() === agora.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Os acontecimentos da conversa que a tela já conhece, com a hora de cada um. */
function acontecimentos(
  c: ConversaComContato,
  nomeDe: (pessoaId: string) => string,
): Omit<Extract<ItemDaLinha, { tipo: "acontecimento" }>, "chave">[] {
  const lista: Omit<Extract<ItemDaLinha, { tipo: "acontecimento" }>, "chave">[] = [];
  if (c.passagem) {
    lista.push({
      tipo: "acontecimento",
      qual: "passagem",
      em: c.passagem.em,
      texto: `Passada para a equipe (${MOTIVOS_DA_PASSAGEM[c.passagem.motivo]})`,
    });
    if (c.passagem.escaladaEm)
      lista.push({
        tipo: "acontecimento",
        qual: "gestor",
        em: c.passagem.escaladaEm,
        texto: "Ninguém assumiu a tempo: o gestor foi avisado",
      });
  }
  if (c.situacao === "resolvida" && c.resolvidaEm)
    lista.push({
      tipo: "acontecimento",
      qual: "resolvida",
      em: c.resolvidaEm,
      texto: c.resolvidaPor ? `Resolvida por ${nomeDe(c.resolvidaPor)}` : "Resolvida",
    });
  return lista;
}

/** Monta a linha da conversa: dias, grupos de mensagens e acontecimentos, na ordem da hora. */
export function montarLinha(
  conversa: ConversaComContato,
  mensagens: MensagemDaConversa[],
  nomeDe: (pessoaId: string) => string,
  agora: Date = new Date(),
): ItemDaLinha[] {
  type Coisa =
    | { em: string; ordem: number; m: MensagemDaConversa }
    | { em: string; ordem: number; a: ReturnType<typeof acontecimentos>[number] };
  const coisas: Coisa[] = [
    ...mensagens.map((m, i) => ({ em: m.enviadaEm, ordem: i, m })),
    // O acontecimento fica depois das mensagens da mesma hora.
    ...acontecimentos(conversa, nomeDe).map((a, i) => ({ em: a.em, ordem: mensagens.length + i, a })),
  ];
  coisas.sort((x, y) => Date.parse(x.em) - Date.parse(y.em) || x.ordem - y.ordem);

  const linha: ItemDaLinha[] = [];
  let dia = "";
  let ultimo: { grupo: Extract<ItemDaLinha, { tipo: "grupo" }>; autoria: string; em: number } | null = null;
  for (const coisa of coisas) {
    const d = diaDe(coisa.em);
    if (d !== dia) {
      dia = d;
      ultimo = null;
      linha.push({ tipo: "dia", chave: `dia-${d}`, rotulo: rotuloDoDia(coisa.em, agora) });
    }
    if ("a" in coisa) {
      ultimo = null;
      linha.push({ ...coisa.a, chave: `${coisa.a.qual}-${coisa.a.em}` });
      continue;
    }
    const m = coisa.m;
    const quem = autoria(m);
    const em = Date.parse(m.enviadaEm);
    if (ultimo && ultimo.autoria === quem && em - ultimo.em <= MINUTOS_DO_GRUPO * 60_000) {
      ultimo.grupo.mensagens.push(m);
      ultimo.em = em;
      continue;
    }
    const grupo: Extract<ItemDaLinha, { tipo: "grupo" }> = {
      tipo: "grupo",
      chave: `grupo-${m.id}`,
      lado: ladoDa(m),
      em: m.enviadaEm,
      mensagens: [m],
    };
    linha.push(grupo);
    ultimo = { grupo, autoria: quem, em };
  }
  return linha;
}
