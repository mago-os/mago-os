import { describe, expect, it } from "vitest";
import { eFala } from "./fala.ts";

/** O silêncio transcrito (como "..." da ElevenLabs) não conta como fala da pessoa. */
describe("eFala", () => {
  it("reticências, espaços e pontuação não são fala", () => {
    for (const t of ["", "   ", "...", "…", " . . . ", "?!"]) expect(eFala(t)).toBe(false);
  });
  it("qualquer letra ou número é fala", () => {
    for (const t of ["oi", "Sim.", "é", "3", "ok..."]) expect(eFala(t)).toBe(true);
  });
});
