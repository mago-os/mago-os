import { describe, expect, it } from "vitest";
import type { ModuloComPermissao } from "@/acesso";
import {
  acoesQueBatem,
  explicacaoDoAlcance,
  filtrarModulos,
  resumoDoModulo,
  textoDaAcao,
} from "./permissoes-da-pessoa.ts";

const conversas: ModuloComPermissao = {
  id: "conversas",
  nome: "Conversas com contatos",
  acoes: ["ver", "criar", "editar", "excluir"],
  temDadosSensiveis: false,
  permissao: {
    acoes: { ver: "equipe", criar: "meus", editar: "meus", aprovar: "nada", excluir: "nada" },
    verSensiveis: false,
  },
  ajustes: { criar: "meus", editar: "meus" },
};
const canais: ModuloComPermissao = {
  id: "canais",
  nome: "Canais",
  acoes: ["ver", "criar", "editar", "excluir"],
  temDadosSensiveis: false,
  permissao: {
    acoes: { ver: "nada", criar: "nada", editar: "nada", aprovar: "nada", excluir: "nada" },
    verSensiveis: false,
  },
  ajustes: {},
};
const auditoria: ModuloComPermissao = {
  id: "auditoria",
  nome: "Auditoria",
  acoes: ["ver"],
  temDadosSensiveis: true,
  permissao: {
    acoes: { ver: "tudo", criar: "nada", editar: "nada", aprovar: "nada", excluir: "nada" },
    verSensiveis: false,
  },
  ajustes: {},
};
const todos = [conversas, canais, auditoria];
const sem = { texto: "", situacao: "todos", alcance: null } as const;

describe("textos da tela de permissões", () => {
  it("cada ação diz o que faz no módulo; módulo novo sem texto mostra o nome da ação", () => {
    expect(textoDaAcao("conversas", "criar")).toBe("Responder e escrever nota interna");
    expect(textoDaAcao("conversas", "editar")).toMatch(/^Assumir, passar/);
    expect(textoDaAcao("modulo_novo", "aprovar")).toBe("Aprovar");
  });

  it("explica 'Só os meus' e 'Da equipe' onde faz sentido", () => {
    expect(explicacaoDoAlcance("conversas", "meus")).toBe("as conversas de que é dona");
    expect(explicacaoDoAlcance("conversas", "tudo")).toBeNull();
    expect(explicacaoDoAlcance("seguranca", "meus")).toBeNull();
    expect(explicacaoDoAlcance("tarefas", "equipe", ["comercial", "financeiro"])).toBe(
      "também as tarefas da equipe (áreas: comercial, financeiro)",
    );
    expect(explicacaoDoAlcance("tarefas", "equipe", [])).toMatch(/sem área/);
  });

  it("resumo mostra só o que pode, ou 'Não pode nada'", () => {
    expect(resumoDoModulo(conversas)).toBe("Ver: Da equipe · Criar: Só os meus · Editar: Só os meus");
    expect(resumoDoModulo(canais)).toBe("Não pode nada");
  });
});

describe("pesquisa e filtros", () => {
  it("pesquisa pelo que a ação faz, sem acento nem maiúscula", () => {
    expect(filtrarModulos(todos, { ...sem, texto: "responder" }).map((m) => m.id)).toEqual(["conversas"]);
    expect(acoesQueBatem(conversas, "RESPONDER")).toEqual(["criar"]);
    expect(filtrarModulos(todos, { ...sem, texto: "auditoria" }).map((m) => m.id)).toEqual(["auditoria"]);
    expect(acoesQueBatem(conversas, "conversas com")).toEqual(conversas.acoes);
    expect(filtrarModulos(todos, { ...sem, texto: "nada disso" })).toEqual([]);
  });

  it("filtra por ajustados, pode, não pode e alcance", () => {
    expect(filtrarModulos(todos, { ...sem, situacao: "ajustados" }).map((m) => m.id)).toEqual(["conversas"]);
    expect(filtrarModulos(todos, { ...sem, situacao: "pode" }).map((m) => m.id)).toEqual([
      "conversas",
      "auditoria",
    ]);
    expect(filtrarModulos(todos, { ...sem, situacao: "nada" }).map((m) => m.id)).toEqual(["canais"]);
    expect(filtrarModulos(todos, { ...sem, alcance: "meus" }).map((m) => m.id)).toEqual(["conversas"]);
    expect(filtrarModulos(todos, { ...sem, alcance: "tudo" }).map((m) => m.id)).toEqual(["auditoria"]);
  });
});
