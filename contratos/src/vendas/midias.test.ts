import { describe, expect, it } from "vitest";
import { conferirPedidoDeMidia, conferirPedidoDeMudarMidia, TIPOS_DE_MIDIA } from "./midias.ts";

describe("mídias comerciais (M9-05)", () => {
  it("aceita foto, PDF, vídeo e áudio, com descrição para o agente", () => {
    const base = {
      nome: "catalogo.pdf",
      tipo: "application/pdf",
      arquivo: "JVBERi0=",
      descricao: "Mandar quando pedirem o catálogo",
    };
    expect(conferirPedidoDeMidia(base).ok).toBe(true);
    expect(conferirPedidoDeMidia({ ...base, descricao: "  " }).ok).toBe(false);
    expect(conferirPedidoDeMidia({ ...base, tipo: "text/html" }).ok).toBe(false);
    expect(TIPOS_DE_MIDIA).not.toContain("image/svg+xml");
  });
  it("mudar pede pelo menos um campo", () => {
    expect(conferirPedidoDeMudarMidia({}).ok).toBe(false);
    expect(conferirPedidoDeMudarMidia({ arquivada: true }).ok).toBe(true);
  });
});
