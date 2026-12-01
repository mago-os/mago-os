import { ASSINATURA_NO_WHATSAPP_PADRAO, AssinaturaNoWhatsapp, conferir } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { assinaturaDaMensagem } from "./envio.ts";

const base = { agente: "Atendimento", pessoa: "Sandro", empresa: "4xpert" };

describe("assinatura das mensagens no WhatsApp (decisão 0065)", () => {
  it("o padrão não assina nada, como antes", () => {
    for (const autor of ["agente", "pessoa", "sistema", "contato"])
      expect(assinaturaDaMensagem({ ...base, autor, assinatura: ASSINATURA_NO_WHATSAPP_PADRAO })).toBeNull();
  });

  it("agente com o nome do canal e a marca de IA; sem a marca; ou com o nome dele", () => {
    const a = { ...ASSINATURA_NO_WHATSAPP_PADRAO, assinarAgente: true, nomeDoAgente: "Mago" };
    expect(assinaturaDaMensagem({ ...base, autor: "agente", assinatura: a })).toBe("*Mago (IA):*");
    expect(assinaturaDaMensagem({ ...base, autor: "agente", assinatura: { ...a, marcaDeIa: false } })).toBe(
      "*Mago:*",
    );
    expect(
      assinaturaDaMensagem({
        ...base,
        autor: "agente",
        assinatura: { ...a, nomeDoAgente: null, textoDaMarca: "assistente virtual" },
      }),
    ).toBe("*Atendimento (assistente virtual):*");
  });

  it("equipe: primeiro nome, com a empresa, nome fixo ou nenhuma; automáticas com ou sem nome", () => {
    const de = (equipe: (typeof ASSINATURA_NO_WHATSAPP_PADRAO)["equipe"], equipeFixo: string | null = null) =>
      assinaturaDaMensagem({
        ...base,
        autor: "pessoa",
        assinatura: { ...ASSINATURA_NO_WHATSAPP_PADRAO, equipe, equipeFixo },
      });
    expect(de("primeiro_nome")).toBe("*Sandro:*");
    expect(de("primeiro_nome_e_empresa")).toBe("*Sandro, da 4xpert:*");
    expect(de("fixo", "Equipe 4xpert")).toBe("*Equipe 4xpert:*");
    expect(de("nenhuma")).toBeNull();
    expect(
      assinaturaDaMensagem({
        ...base,
        autor: "sistema",
        assinatura: { ...ASSINATURA_NO_WHATSAPP_PADRAO, automaticas: "4xpert" },
      }),
    ).toBe("*4xpert:*");
  });

  it("emoji opcional antes do nome em negrito; sem assinatura, o emoji sozinho não entra", () => {
    const a = {
      ...ASSINATURA_NO_WHATSAPP_PADRAO,
      assinarAgente: true,
      nomeDoAgente: "Mago",
      equipe: "primeiro_nome" as const,
      automaticas: "4xpert",
      emojiDoAgente: "🤖",
      emojiDaEquipe: "👤",
      emojiDasAutomaticas: "🔔",
    };
    expect(assinaturaDaMensagem({ ...base, autor: "agente", assinatura: a })).toBe("🤖 *Mago (IA):*");
    expect(assinaturaDaMensagem({ ...base, autor: "pessoa", assinatura: a })).toBe("👤 *Sandro:*");
    expect(assinaturaDaMensagem({ ...base, autor: "sistema", assinatura: a })).toBe("🔔 *4xpert:*");
    expect(
      assinaturaDaMensagem({ ...base, autor: "pessoa", assinatura: { ...a, equipe: "nenhuma" } }),
    ).toBeNull();
    // Canal guardado antes dos emojis (sem os campos): como antes.
    const { emojiDoAgente: _e, ...antigo } = a;
    expect(assinaturaDaMensagem({ ...base, autor: "agente", assinatura: antigo })).toBe("*Mago (IA):*");
  });

  it("o emoji aceita só emoji ou poucos símbolos, sem texto", () => {
    const ok = (v: string) =>
      conferir(AssinaturaNoWhatsapp, { ...ASSINATURA_NO_WHATSAPP_PADRAO, emojiDoAgente: v }).ok;
    expect(ok("🤖")).toBe(true);
    expect(ok("👩‍💻")).toBe(true);
    expect(ok("IA")).toBe(false);
    expect(ok("🤖".repeat(9))).toBe(false);
    expect(ok(" ")).toBe(false);
  });
});
