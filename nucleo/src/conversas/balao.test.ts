import { createHash } from "node:crypto";
import { NOMES_NO_BALAO_PADRAO } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { criarDesafio, desafioValido, nomeNoBalao, politicaDoQuadro, provaValida } from "./balao.ts";
import { paginaSemDados } from "./servico.ts";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const CANAL = "01900000-0000-7000-8000-000000000001";

describe("balão do site", () => {
  it("o desafio é do canal, assinado, vale depois de 2 segundos e por 10 minutos", () => {
    const agora = Date.now();
    const d = criarDesafio(SEGREDO, CANAL, agora);
    expect(desafioValido(SEGREDO, CANAL, d, agora + 1000)).toBe(false);
    expect(desafioValido(SEGREDO, CANAL, d, agora + 3000)).toBe(true);
    expect(desafioValido(SEGREDO, CANAL, d, agora + 11 * 60_000)).toBe(false);
    expect(desafioValido(SEGREDO, "01900000-0000-7000-8000-000000000002", d, agora + 3000)).toBe(false);
    expect(desafioValido("outro-segredo-com-mais-de-32-caracteres!", CANAL, d, agora + 3000)).toBe(false);
    const [corpo] = d.split(".");
    expect(desafioValido(SEGREDO, CANAL, `${corpo}.assinatura-errada`, agora + 3000)).toBe(false);
  });

  it("a prova confere os bits zerados do começo do SHA-256", () => {
    const d = "desafio";
    const zero = (n: number) => createHash("sha256").update(`${d}:${n}`).digest()[0] === 0;
    let n = 0;
    while (!zero(n)) n++;
    expect(provaValida(d, String(n), 8)).toBe(true);
    let m = n + 1;
    while (zero(m)) m++;
    expect(provaValida(d, String(m), 8)).toBe(false);
  });

  it("a página do quadro só abre nos domínios do canal", () => {
    expect(politicaDoQuadro(["https://a.com.br", "https://www.b.com"])).toContain(
      "frame-ancestors https://a.com.br https://www.b.com",
    );
  });

  it("guarda a página sem o que vem depois do ? e do #", () => {
    expect(paginaSemDados("https://loja.com.br/p/1?email=a@b.c#x")).toBe("https://loja.com.br/p/1");
    expect(paginaSemDados("javascript:alert(1)")).toBeNull();
    expect(paginaSemDados("não é endereço")).toBeNull();
  });

  it("os nomes que o visitante vê: o de sempre, ou os que o canal escolheu, com a marca de IA no agente", () => {
    const base = { agente: "Atendimento", pessoa: "Sandro", canal: "Site 4xpert", empresa: "4xpert" };
    const padrao = { ...base, nomes: NOMES_NO_BALAO_PADRAO };
    expect(nomeNoBalao({ ...padrao, autor: "contato" })).toEqual({ nome: null });
    expect(nomeNoBalao({ ...padrao, autor: "agente" })).toEqual({
      nome: "Atendimento",
      marca: "assistente virtual",
    });
    expect(nomeNoBalao({ ...padrao, autor: "pessoa" })).toEqual({ nome: "Sandro" });
    expect(nomeNoBalao({ ...padrao, autor: "sistema" })).toEqual({ nome: "Site 4xpert" });

    const escolhidos = {
      ...base,
      nomes: {
        agente: "Mago",
        equipe: "primeiro_nome_e_empresa" as const,
        equipeFixo: null,
        automaticas: "4xpert",
        marcaDeIa: false,
        textoDaMarca: "assistente virtual",
      },
    };
    expect(nomeNoBalao({ ...escolhidos, autor: "agente" })).toEqual({ nome: "Mago" });
    expect(nomeNoBalao({ ...escolhidos, autor: "pessoa" })).toEqual({ nome: "Sandro, da 4xpert" });
    expect(nomeNoBalao({ ...escolhidos, autor: "sistema" })).toEqual({ nome: "4xpert" });
    const fixo = {
      ...escolhidos,
      nomes: { ...escolhidos.nomes, equipe: "fixo" as const, equipeFixo: "4xpert" },
    };
    expect(nomeNoBalao({ ...fixo, autor: "pessoa" })).toEqual({ nome: "4xpert" });
    const outraMarca = { ...padrao, nomes: { ...NOMES_NO_BALAO_PADRAO, textoDaMarca: "IA" } };
    expect(nomeNoBalao({ ...outraMarca, autor: "agente" })).toEqual({ nome: "Atendimento", marca: "IA" });
  });
});
