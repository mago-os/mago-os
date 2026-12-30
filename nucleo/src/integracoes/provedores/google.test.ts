import { describe, expect, it } from "vitest";
import { ESCOPO_EVENTOS, ESCOPO_LISTA_DE_AGENDAS, permissoesDoGoogle } from "./google.ts";

describe("permissoesDoGoogle", () => {
  it("troca o nome longo do e-mail pelo do catálogo e deixa o openid de fora", () => {
    const scope = `${ESCOPO_LISTA_DE_AGENDAS} https://www.googleapis.com/auth/userinfo.email ${ESCOPO_EVENTOS} openid`;
    expect(permissoesDoGoogle(scope)).toEqual([ESCOPO_LISTA_DE_AGENDAS, "email", ESCOPO_EVENTOS]);
  });

  it("sem permissões, devolve a lista vazia", () => {
    expect(permissoesDoGoogle(undefined)).toEqual([]);
    expect(permissoesDoGoogle("")).toEqual([]);
  });
});
