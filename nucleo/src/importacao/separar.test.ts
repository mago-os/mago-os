import { describe, expect, it } from "vitest";
import {
  MARCA_DO_SEGREDO,
  memoriasDe,
  nomeDeSkill,
  paragrafos,
  paresDeExemplo,
  separarPecas,
  tirarSegredos,
} from "./separar.ts";

const arquivo = (caminho: string, texto: string, pdf = false) => ({ caminho, texto, pdf });

/** Valor falso montado na hora: assim nenhum texto com cara de chave fica no código (o gitleaks barra). */
const FALSO = ["abcd", "1234", "efgh", "5678"].join("");

describe("tirarSegredos", () => {
  it("tira chaves, senhas, chave privada e CPF, e diz a linha (nunca o valor)", () => {
    const texto = [
      "Use a chave sk-ant-api03-abcdefghijklmnopqrstuvwxyz para o Claude.",
      `api_key = '${FALSO}'`,
      "A senha do painel é Segredo#2026",
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIEowIBAAKCAQEAx",
      "-----END RSA PRIVATE KEY-----",
      "CPF do dono: 529.982.247-25",
      "Tudo certo aqui.",
    ].join("\n");
    const r = tirarSegredos(texto, "CLAUDE.md");
    expect(r.texto).not.toContain("sk-ant-api03");
    expect(r.texto).not.toContain(FALSO);
    expect(r.texto).not.toContain("Segredo#2026");
    expect(r.texto).not.toContain("MIIEowIBAAKCAQEAx");
    expect(r.texto).not.toContain("529.982.247-25");
    expect(r.texto).toContain(MARCA_DO_SEGREDO);
    expect(r.texto).toContain("Tudo certo aqui.");
    // As linhas continuam no lugar (a chave privada ocupa as mesmas três).
    expect(r.texto.split("\n")).toHaveLength(8);
    expect(r.segredos.map((s) => s.linha)).toEqual([1, 2, 3, 4, 7]);
    expect(JSON.stringify(r.segredos)).not.toContain("Segredo");
    expect(r.segredos.every((s) => s.caminho === "CLAUDE.md")).toBe(true);
  });

  it("deixa o texto comum em paz (a palavra senha sem valor, números que não são CPF)", () => {
    const texto = "Nunca peça a senha ao cliente.\nO pedido 123.456.789-00 chegou.";
    const r = tirarSegredos(texto, null);
    expect(r.segredos).toEqual([]);
    expect(r.texto).toBe(texto);
  });
});

describe("as partes", () => {
  it("parágrafos prendem o título ao texto seguinte", () => {
    expect(paragrafos("# Tom\n\nSeja breve.\n\n## Preços\nNunca invente preço.")).toEqual([
      "# Tom\n\nSeja breve.",
      "## Preços\nNunca invente preço.",
    ]);
  });

  it("texto sem linha em branco é separado por linha, com a lista presa à linha de cima", () => {
    expect(
      paragrafos(
        "Você é a Luna.\nA clínica abre às 9h.\nRegras:\n- Confirme o nome.\n- Confirme o horário.\nUse o plugin.",
      ),
    ).toEqual([
      "Você é a Luna.",
      "A clínica abre às 9h.",
      "Regras:\n- Confirme o nome.\n- Confirme o horário.",
      "Use o plugin.",
    ]);
    expect(paragrafos("# Tom\nSeja breve.")).toEqual(["# Tom\n\nSeja breve."]);
  });

  it("nome de skill vira letras, números e hífens", () => {
    expect(nomeDeSkill("Atendimento Pós-Venda!")).toBe("atendimento-pos-venda");
    expect(nomeDeSkill("x")).toBe("skill-importada");
  });

  it("pares de exemplo em vários formatos", () => {
    expect(
      paresDeExemplo("Pergunta: Qual o prazo?\nResposta: 30 dias.\n\nQ: Tem garantia?\nA: Tem, de 1 ano."),
    ).toEqual([
      { pedido: "Qual o prazo?", resposta: "30 dias." },
      { pedido: "Tem garantia?", resposta: "Tem, de 1 ano." },
    ]);
  });

  it("memórias: uma por item; com cabeçalho, uma por arquivo", () => {
    expect(
      memoriasDe("# Memórias\n\n- O Sandro prefere relatório às sextas.\n- A loja fecha domingo.").map(
        (m) => m.texto,
      ),
    ).toEqual(["O Sandro prefere relatório às sextas.", "A loja fecha domingo."]);
    expect(
      memoriasDe(
        "---\nname: tom\ndescription: o tom\ntype: feedback\n---\n\nResponder sem gírias.\n\n**Why:** pedido do cliente.",
      ).map((m) => m.texto),
    ).toEqual(["Responder sem gírias."]);
  });
});

describe("separarPecas", () => {
  it("cada arquivo cai no seu lugar pelo nome", () => {
    const { pecas, segredos } = separarPecas({
      origem: "pasta",
      nome: "Agente de suporte",
      arquivos: [
        arquivo(
          "suporte/CLAUDE.md",
          "# Suporte\n\nResponda em português.\n\nUse a chave sk-ant-api03-abcdefghijklmnopqrstuvwxyz.",
        ),
        arquivo(
          "suporte/.claude/skills/reembolso/SKILL.md",
          "---\nname: reembolso\ndescription: Como tratar pedido de reembolso\n---\n\nConfira o pedido.",
        ),
        arquivo("suporte/.claude/skills/reembolso/modelo.md", "Modelo de resposta."),
        arquivo("suporte/memory/MEMORY.md", "- [Tom](tom.md)"),
        arquivo("suporte/memory/tom.md", "---\nname: tom\n---\n\nO cliente prefere respostas curtas."),
        arquivo("suporte/exemplos.md", "Pergunta: Qual o prazo?\nResposta: 30 dias úteis."),
        arquivo("suporte/docs/politica.md", "# Política de trocas\n\nTroca em 7 dias."),
        arquivo("suporte/docs/manual.pdf", "", true),
        arquivo("suporte/node_modules/x/README.md", "lixo"),
        arquivo("suporte/vazio.md", "   "),
      ],
    });
    const de = (caminho: string) => pecas.filter((p) => p.caminho === caminho).map((p) => p.destino);
    expect(de("suporte/CLAUDE.md")).toEqual(["instrucoes", "instrucoes"]);
    expect(de("suporte/.claude/skills/reembolso/SKILL.md")).toEqual(["skill"]);
    expect(de("suporte/.claude/skills/reembolso/modelo.md")).toEqual([]);
    expect(de("suporte/memory/MEMORY.md")).toEqual(["fora"]);
    expect(de("suporte/memory/tom.md")).toEqual(["memoria"]);
    expect(de("suporte/exemplos.md")).toEqual(["exemplo"]);
    expect(de("suporte/docs/politica.md")).toEqual(["documento"]);
    expect(de("suporte/docs/manual.pdf")).toEqual(["documento"]);
    expect(de("suporte/node_modules/x/README.md")).toEqual(["fora"]);
    expect(de("suporte/vazio.md")).toEqual(["fora"]);

    const skill = pecas.find((p) => p.destino === "skill");
    expect(skill?.nome).toBe("reembolso");
    expect(skill?.descricao).toBe("Como tratar pedido de reembolso");
    expect(skill?.texto).toContain("Modelo de resposta.");
    expect(pecas.find((p) => p.caminho === "suporte/docs/politica.md")?.nome).toBe("Política de trocas");
    expect(pecas.find((p) => p.destino === "memoria")?.texto).toBe("O cliente prefere respostas curtas.");
    expect(segredos).toEqual([{ caminho: "suporte/CLAUDE.md", linha: 5, tipo: "chave de API" }]);
    expect(JSON.stringify(pecas)).not.toContain("sk-ant-api03");
    expect(pecas.filter((p) => p.destino === "fora").every((p) => !p.ligada && p.aviso)).toBe(true);
  });

  it("o texto colado de um GPT vira as instruções, parágrafo a parágrafo", () => {
    const { pecas } = separarPecas({
      origem: "texto",
      nome: "GPT de vendas",
      textoColado: "Você é o vendedor da loja.\n\nSempre ofereça a garantia estendida.",
      arquivos: [],
    });
    expect(pecas.map((p) => [p.destino, p.camada, p.caminho])).toEqual([
      ["instrucoes", "agente", null],
      ["instrucoes", "agente", null],
    ]);
  });
});
