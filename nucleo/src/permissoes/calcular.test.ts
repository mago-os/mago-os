import type { DeclaracaoDeModulo } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { filtroDoAlcance, permissaoNoModulo } from "./calcular.ts";
import { catalogoDeModulos } from "./modulos.ts";

const CRM: DeclaracaoDeModulo = {
  id: "crm",
  nome: "CRM",
  acoes: ["ver", "criar", "editar", "aprovar", "excluir"],
  temDadosSensiveis: true,
  area: "comercial",
};
const PESSOAS = catalogoDeModulos().get("pessoas") as DeclaracaoDeModulo;

describe("cálculo das permissões", () => {
  it("administrador: tudo, inclusive dados sensíveis, e ajustes não o limitam", () => {
    const p = permissaoNoModulo({ perfil: "administrador", area: null }, CRM, [
      { modulo: "crm", acao: "excluir", alcance: "nada" },
    ]);
    expect(p.acoes).toEqual({ ver: "tudo", criar: "tudo", editar: "tudo", aprovar: "tudo", excluir: "tudo" });
    expect(p.verSensiveis).toBe(true);
  });

  it("gestor: tudo da equipe na área dele, nada nas outras", () => {
    const naArea = permissaoNoModulo({ perfil: "gestor_area", area: "comercial" }, CRM, []);
    expect(naArea.acoes).toEqual({
      ver: "equipe",
      criar: "equipe",
      editar: "equipe",
      aprovar: "equipe",
      excluir: "equipe",
    });
    expect(naArea.verSensiveis).toBe(false);
    const fora = permissaoNoModulo({ perfil: "gestor_area", area: "financeiro" }, CRM, []);
    expect(Object.values(fora.acoes).every((a) => a === "nada")).toBe(true);
  });

  it("financeiro: o gestor da área vê os dados sensíveis de saída; o membro e as outras áreas, não", () => {
    const FINANCEIRO = catalogoDeModulos().get("financeiro") as DeclaracaoDeModulo;
    const gestor = permissaoNoModulo({ perfil: "gestor_area", area: "financeiro" }, FINANCEIRO, []);
    expect(gestor.verSensiveis).toBe(true);
    expect(gestor.acoes.aprovar).toBe("equipe");
    const membro = permissaoNoModulo({ perfil: "funcionario", area: "financeiro" }, FINANCEIRO, []);
    expect(membro.verSensiveis).toBe(false);
    expect(membro.acoes).toMatchObject({ ver: "meus", criar: "meus", aprovar: "nada" });
    const outraArea = permissaoNoModulo({ perfil: "gestor_area", area: "comercial" }, FINANCEIRO, []);
    expect(outraArea.verSensiveis).toBe(false);
    expect(outraArea.acoes.ver).toBe("nada");
    const tirado = permissaoNoModulo({ perfil: "gestor_area", area: "financeiro" }, FINANCEIRO, [
      { modulo: "financeiro", acao: "ver_sensiveis", alcance: "nada" },
    ]);
    expect(tirado.verSensiveis).toBe(false);
  });

  it("funcionário: ver, criar e editar só os próprios itens na área dele; aprovar e excluir, não", () => {
    const p = permissaoNoModulo({ perfil: "funcionario", area: "comercial" }, CRM, []);
    expect(p.acoes).toEqual({ ver: "meus", criar: "meus", editar: "meus", aprovar: "nada", excluir: "nada" });
    const semArea = permissaoNoModulo({ perfil: "funcionario", area: null }, CRM, []);
    expect(semArea.acoes.ver).toBe("nada");
  });

  it("ajustes do administrador sobem ou descem uma ação e liberam dados sensíveis", () => {
    const p = permissaoNoModulo({ perfil: "funcionario", area: "comercial" }, CRM, [
      { modulo: "crm", acao: "ver", alcance: "equipe" },
      { modulo: "crm", acao: "editar", alcance: "nada" },
      { modulo: "crm", acao: "ver_sensiveis", alcance: "tudo" },
      { modulo: "financeiro", acao: "ver", alcance: "tudo" },
    ]);
    expect(p.acoes).toMatchObject({ ver: "equipe", editar: "nada", criar: "meus" });
    expect(p.verSensiveis).toBe(true);
  });

  it("ajuste de ação que o módulo não declara é ignorado", () => {
    const p = permissaoNoModulo({ perfil: "funcionario", area: null }, PESSOAS, [
      { modulo: "pessoas", acao: "aprovar", alcance: "tudo" },
    ]);
    expect(p.acoes.aprovar).toBe("nada");
    expect(p.acoes.ver).toBe("meus");
  });

  it("alcance vira filtro: equipe sem área vira só os meus", () => {
    expect(filtroDoAlcance("nada", "p", ["comercial"])).toBeNull();
    expect(filtroDoAlcance("tudo", "p", [])).toEqual({ tipo: "tudo" });
    expect(filtroDoAlcance("equipe", "p", ["comercial", "financeiro"])).toEqual({
      tipo: "equipe",
      areas: ["comercial", "financeiro"],
      pessoaId: "p",
    });
    expect(filtroDoAlcance("equipe", "p", [])).toEqual({ tipo: "meus", pessoaId: "p" });
    expect(filtroDoAlcance("equipe", "p", undefined)).toEqual({ tipo: "meus", pessoaId: "p" });
  });

  describe("várias áreas, com o papel em cada uma (decisão 0068)", () => {
    const TAREFAS = catalogoDeModulos().get("tarefas") as DeclaracaoDeModulo;
    const CONVERSAS = catalogoDeModulos().get("conversas") as DeclaracaoDeModulo;
    const misto = {
      perfil: "gestor_area" as const,
      area: "comercial",
      areas: [
        { area: "comercial", papel: "gestor" as const },
        { area: "financeiro", papel: "membro" as const },
      ],
    };

    it("gestora do comercial e membro do financeiro: 'equipe' nas tarefas cobre só o comercial", () => {
      const p = permissaoNoModulo(misto, TAREFAS, []);
      expect(p.acoes.ver).toBe("equipe");
      expect(p.areasDaEquipe?.ver).toEqual(["comercial"]);
    });

    it("conversas: o gestor vê tudo, então não sobra área a filtrar", () => {
      const p = permissaoNoModulo(misto, CONVERSAS, []);
      expect(p.acoes.ver).toBe("tudo");
      expect(p.areasDaEquipe?.ver).toEqual([]);
    });

    it("membro de duas áreas: as conversas dos números das duas", () => {
      const p = permissaoNoModulo(
        {
          perfil: "funcionario",
          area: "atendimento",
          areas: [
            { area: "atendimento", papel: "membro" },
            { area: "financeiro", papel: "membro" },
          ],
        },
        CONVERSAS,
        [],
      );
      expect(p.acoes.ver).toBe("equipe");
      expect(p.areasDaEquipe?.ver).toEqual(["atendimento", "financeiro"]);
      expect(
        permissaoNoModulo({ perfil: "funcionario", area: "atendimento", areas: [] }, TAREFAS, []).acoes.ver,
      ).toBe("meus");
    });

    it("ajuste em 'equipe' vale para todas as áreas da pessoa", () => {
      const p = permissaoNoModulo(misto, TAREFAS, [
        { modulo: "tarefas", acao: "excluir", alcance: "equipe" },
      ]);
      expect(p.acoes.excluir).toBe("equipe");
      expect(p.areasDaEquipe?.excluir).toEqual(["comercial", "financeiro"]);
    });

    it("módulo de uma área: gestor só onde é gestor, 'meus' onde é membro", () => {
      const naGestao = permissaoNoModulo(misto, CRM, []);
      expect(naGestao.acoes.excluir).toBe("equipe");
      expect(naGestao.areasDaEquipe?.excluir).toEqual(["comercial"]);
      const FIN: DeclaracaoDeModulo = { ...CRM, id: "fin", area: "financeiro" };
      expect(permissaoNoModulo(misto, FIN, []).acoes).toMatchObject({ ver: "meus", excluir: "nada" });
    });

    it("sem a lista (código antigo), vale a área do resumo com o perfil", () => {
      const p = permissaoNoModulo({ perfil: "gestor_area", area: "comercial" }, TAREFAS, []);
      expect(p.areasDaEquipe?.ver).toEqual(["comercial"]);
    });
  });

  it("o catálogo recusa módulo fora do contrato ou repetido", () => {
    expect(() => catalogoDeModulos([{ ...CRM, id: "CRM!" }])).toThrow(/fora do contrato/);
    expect(() => catalogoDeModulos([CRM, CRM])).toThrow(/repetido/);
  });
});
