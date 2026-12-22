import { describe, expect, it } from "vitest";
import { conversaCurta, cortarFalas, type Fala } from "./episodios.ts";
import { type FatoQueVale, interpretarExtracao, nomesENumerosBatem, textoParaOModelo } from "./extracao.ts";

const em = "2026-12-10T15:00:00.000Z";
const falas: Fala[] = [
  { quem: "contato", nome: "Maria", texto: "Oi! Nosso orçamento é de R$ 12 mil para o site novo.", em },
  { quem: "agente", agenteId: "a1", nome: "Sofia", texto: "Perfeito, eu te mando a proposta até sexta.", em },
  { quem: "contato", nome: "Maria", texto: "Ótimo. Meu CPF é 529.982.247-25 para o cadastro.", em },
  { quem: "pessoa", pessoaId: "p1", nome: "Ana", texto: "Combinado, 10% de desconto na implantação.", em },
];
const fatos: FatoQueVale[] = [{ id: "f-antigo", tipo: "fato", texto: "Orçamento de R$ 8 mil" }];

describe("interpretarExtracao", () => {
  it("aceita só a citação que está na fala apontada, e marca quem disse", () => {
    const itens = interpretarExtracao(
      {
        itens: [
          {
            acao: "muda",
            fato: "F1",
            texto: "Orçamento de R$ 12 mil",
            tipo: "fato",
            fala: 1,
            citacao: "orçamento é de R$ 12 mil",
            confianca: "alta",
          },
          {
            acao: "novo",
            texto: "Inventado",
            tipo: "fato",
            fala: 1,
            citacao: "frase que não existe",
            confianca: "alta",
          },
          { acao: "novo", texto: "Fala errada", tipo: "fato", fala: 9, citacao: "Oi!", confianca: "alta" },
          {
            acao: "novo",
            texto: "Mandar proposta",
            tipo: "compromisso",
            fala: 2,
            citacao: "te mando a proposta até sexta",
            confianca: "alta",
            prazo: "2026-12-12",
          },
        ],
      },
      falas,
      fatos,
      "conversa",
      "2026-12-10",
    );
    expect(itens.map((i) => [i.acao, i.fatoId, i.tipo, i.fala.quem, i.prazo])).toEqual([
      ["muda", "f-antigo", "fato", "contato", null],
      ["novo", null, "compromisso", "agente", "2026-12-12"],
    ]);
  });

  it("o cliente não faz compromisso, motivo da perda só em negócio, saúde e confirmação sem fato saem", () => {
    const itens = interpretarExtracao(
      {
        itens: [
          {
            acao: "novo",
            texto: "Promete pagar",
            tipo: "compromisso",
            fala: 1,
            citacao: "Oi!",
            confianca: "media",
            prazo: "2026-12-20",
          },
          {
            acao: "novo",
            texto: "Perdeu pelo preço",
            tipo: "motivo_da_perda",
            fala: 1,
            citacao: "Oi!",
            confianca: "media",
          },
          {
            acao: "novo",
            texto: "Está grávida",
            tipo: "fato",
            fala: 1,
            citacao: "Oi!",
            confianca: "alta",
            saude: true,
          },
          {
            acao: "confirma",
            fato: "F7",
            texto: "x",
            tipo: "fato",
            fala: 1,
            citacao: "Oi!",
            confianca: "alta",
          },
        ],
      },
      falas,
      fatos,
      "conversa",
      "2026-12-10",
    );
    expect(itens.map((i) => [i.tipo, i.prazo])).toEqual([
      ["fato", null],
      ["fato", null],
    ]);
  });

  it("mascara o CPF no fato e na citação, e a data futura vira a do episódio", () => {
    const [item] = interpretarExtracao(
      {
        itens: [
          {
            acao: "novo",
            texto: "CPF 529.982.247-25",
            tipo: "fato",
            fala: 3,
            citacao: "Meu CPF é 529.982.247-25",
            confianca: "alta",
            valido_desde: "2027-01-01",
          },
        ],
      },
      falas,
      [],
      "conversa",
      "2026-12-10",
    );
    expect(item?.texto).toBe("CPF [CPF removido]");
    expect(item?.citacao).not.toContain("529");
    expect(item?.validoDesde).toBe("2026-12-10");
  });

  it("resposta torta não quebra", () => {
    expect(interpretarExtracao(null, falas, fatos, "conversa", "2026-12-10")).toEqual([]);
    expect(interpretarExtracao({ itens: "x" }, falas, fatos, "conversa", "2026-12-10")).toEqual([]);
  });

  it("o texto ao modelo numera os fatos e as falas", () => {
    const t = textoParaOModelo(falas.slice(0, 2), fatos, "conversa", "2026-12-10");
    expect(t).toContain("[F1] (fato) Orçamento de R$ 8 mil");
    expect(t).toContain("[2] Nós (agente) Sofia: Perfeito");
  });
});

describe("guarda contra repetidos", () => {
  const pedro = "O filho de Sandro se chama Pedro Henrique e faz aniversário em Março.";
  it("só junta quando os nomes e números do fato novo estão no que já vale", () => {
    expect(nomesENumerosBatem("O filho de Sandro se chama Pedro Henrique.", pedro)).toBe(true);
    expect(nomesENumerosBatem("Sandro tem um filho chamado Pedro Henrique", pedro)).toBe(true);
    expect(nomesENumerosBatem("O filho de Sandro se chama João.", pedro)).toBe(false);
    expect(nomesENumerosBatem("Orçamento de R$ 12 mil", "Orçamento de R$ 8 mil")).toBe(false);
    expect(nomesENumerosBatem("Orçamento de R$ 8 mil para o site", "Orçamento de R$ 8 mil")).toBe(true);
    expect(nomesENumerosBatem("Prefere ser atendido à tarde", "Sandro prefere ser atendido à tarde.")).toBe(
      true,
    );
  });
});

describe("episódios", () => {
  it("conversa curta: menos de 3 mensagens ou 200 caracteres do cliente", () => {
    expect(conversaCurta([{ quem: "contato", nome: null, texto: "Oi, tudo bem?", em }])).toBe(true);
    // Curta, mas com o orçamento do cliente e a nossa promessa de prazo: vai para a IA.
    expect(conversaCurta(falas)).toBe(false);
    const longa = Array.from({ length: 3 }, () => ({ ...falas[0], texto: "x".repeat(80) }) as Fala);
    expect(conversaCurta(longa)).toBe(false);
  });

  it("conversa curta com um dado do cliente ou uma promessa nossa vai para a IA; oi e obrigado, não", () => {
    const fala = (quem: Fala["quem"], texto: string): Fala => ({ quem, nome: null, texto, em });
    expect(conversaCurta([fala("contato", "Oi"), fala("agente", "Olá! Como posso ajudar?")])).toBe(true);
    expect(conversaCurta([fala("contato", "Obrigado!"), fala("pessoa", "Por nada!")])).toBe(true);
    expect(conversaCurta([fala("contato", "meu filho se chama João")])).toBe(false);
    expect(conversaCurta([fala("contato", "Prefiro ser atendido à tarde.")])).toBe(false);
    expect(conversaCurta([fala("contato", "Faço ANIVERSÁRIO em março")])).toBe(false);
    expect(
      conversaCurta([fala("contato", "Manda a proposta?"), fala("pessoa", "Mando sim, até sexta.")]),
    ).toBe(false);
    expect(conversaCurta([fala("contato", "Ok"), fala("agente", "Vou verificar e te retorno.")])).toBe(false);
  });

  it("corta no limite ficando com as falas mais novas", () => {
    const cortadas = cortarFalas(
      [
        { quem: "contato", nome: null, texto: "a".repeat(10), em },
        { quem: "contato", nome: null, texto: "b".repeat(10), em },
      ],
      15,
    );
    expect(cortadas.map((f) => f.texto)).toEqual(["aaaaa", "bbbbbbbbbb"]);
  });
});
