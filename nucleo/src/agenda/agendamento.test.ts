import { REGRAS_PADRAO_DO_LINK } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import {
  apelidoDoNome,
  chaveDoCodigoDoLink,
  codigoDoLink,
  horariosDoLink,
  urlDoLink,
} from "./agendamento.ts";
import type { Disponibilidade } from "./expediente.ts";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const CHAVE = "0b9a6d3e-1f2a-4c5b-8d7e-9f0a1b2c3d4e";

describe("link de agendamento: funções puras", () => {
  it("o apelido sai do nome, sem acento e com hífen", () => {
    expect(apelidoDoNome("Ana Souza")).toBe("ana-souza");
    expect(apelidoDoNome("  João  da Conceição! ")).toBe("joao-da-conceicao");
    expect(apelidoDoNome("***")).toBe("agenda");
  });

  it("o código volta à chave só com a assinatura certa", () => {
    const codigo = codigoDoLink(SEGREDO, CHAVE);
    expect(chaveDoCodigoDoLink(SEGREDO, codigo)).toBe(CHAVE);
    expect(chaveDoCodigoDoLink("outro-segredo-com-mais-de-32-caracteres", codigo)).toBeNull();
    expect(chaveDoCodigoDoLink(SEGREDO, `${codigo.slice(0, -1)}A`)).toBeNull();
    expect(chaveDoCodigoDoLink(SEGREDO, "nada")).toBeNull();
  });

  it("o link da pessoa usa o endereço da empresa; sem ele, o código", () => {
    const o = { urlPublica: "https://app.teste.invalid", segredo: SEGREDO };
    const l = { chave: CHAVE, tipo: "pessoa" as const, apelido: "ana" };
    expect(urlDoLink(o, l, "4xpert")).toBe("https://app.teste.invalid/agendar/4xpert/ana");
    expect(urlDoLink(o, l, null)).toBe(`https://app.teste.invalid/agendar/${codigoDoLink(SEGREDO, CHAVE)}`);
    expect(urlDoLink(o, { ...l, tipo: "reuniao", apelido: null }, "4xpert")).toContain("/agendar/");
  });

  describe("horários", () => {
    const ana: Disponibilidade = {
      pessoaId: "ana",
      nome: "Ana",
      fuso: "America/Sao_Paulo",
      expediente: { "1": [["09:00", "12:00"]] },
      segueFeriados: true,
      ausente: new Set(),
    };
    // Segunda, 04/01/2027. O "agora" é a sexta anterior.
    const base = {
      pessoas: [ana],
      feriados: new Map<string, string>(),
      ocupados: [],
      regras: { ...REGRAS_PADRAO_DO_LINK, antecedenciaEmMinutos: 0, intervaloEmMinutos: 0 },
      fuso: "America/Sao_Paulo",
      fusoDoDono: "America/Sao_Paulo",
      marcadasNoDia: new Map<string, number>(),
      de: "2027-01-04",
      ate: "2027-01-04",
      ultimoInicio: new Date("2027-01-20T00:00:00Z"),
      agora: new Date("2027-01-01T12:00:00Z"),
    };
    const horas = (r: ReturnType<typeof horariosDoLink>) => r[0]?.horarios.map((h) => h.hora);

    it("só dentro do expediente, em passos de 30 minutos", () => {
      expect(horas(horariosDoLink(base))).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"]);
    });

    it("no fuso de quem olha", () => {
      expect(horas(horariosDoLink({ ...base, fuso: "Europe/Lisbon" }))?.[0]).toBe("12:00");
    });

    it("o compromisso tira o horário, com o intervalo antes e depois", () => {
      const ocupados = [
        { pessoaId: "ana", de: Date.parse("2027-01-04T13:00:00Z"), ate: Date.parse("2027-01-04T13:30:00Z") },
      ];
      expect(horas(horariosDoLink({ ...base, ocupados }))).toEqual([
        "09:00",
        "09:30",
        "10:30",
        "11:00",
        "11:30",
      ]);
      const comFolga = horariosDoLink({
        ...base,
        ocupados,
        regras: { ...base.regras, intervaloEmMinutos: 15 },
      });
      expect(horas(comFolga)).toEqual(["09:00", "11:00", "11:30"]);
    });

    it("antecedência, feriado e limite por dia", () => {
      const cedo = horariosDoLink({
        ...base,
        agora: new Date("2027-01-04T12:10:00Z"),
        regras: { ...base.regras, antecedenciaEmMinutos: 60 },
      });
      expect(horas(cedo)?.[0]).toBe("10:30");
      expect(horas(horariosDoLink({ ...base, feriados: new Map([["2027-01-04", "Feriado"]]) }))).toEqual([]);
      const cheio = horariosDoLink({
        ...base,
        regras: { ...base.regras, limitePorDia: 2 },
        marcadasNoDia: new Map([["2027-01-04", 2]]),
      });
      expect(horas(cheio)).toEqual([]);
    });
  });
});
