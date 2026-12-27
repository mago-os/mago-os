import { FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL } from "@mago-os/contratos";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parametrosParaElevenLabs, vozEmTempoRealDeVerdade } from "./provedores.ts";

/** A voz em tempo real pela ElevenLabs: o agente é criado com ferramentas no formato que ela aceita, sem rede. */
describe("voz em tempo real pela ElevenLabs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("tira o additionalProperties dos parâmetros, em qualquer nível", () => {
    expect(
      parametrosParaElevenLabs({
        type: "object",
        additionalProperties: false,
        properties: { a: { type: "object", additionalProperties: false, properties: {} } },
        required: ["a"],
      }),
    ).toEqual({ type: "object", properties: { a: { type: "object", properties: {} } }, required: ["a"] });
  });

  it("cria o agente sem additionalProperties nas ferramentas e abre a conversa", async () => {
    const pedidos: { url: string; corpo: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        pedidos.push({ url, corpo: init?.body ? JSON.parse(String(init.body)) : null });
        if (url.includes("/agents/create")) return Response.json({ agent_id: "agent_123" });
        return Response.json({ signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?x=1" });
      }),
    );
    const r = await vozEmTempoRealDeVerdade().conectar(
      {
        id: "c",
        provedor: "elevenlabs",
        endereco: null,
        chave: "k",
        modelo: "eleven_flash_v2_5",
        agenteNoProvedor: null,
      },
      { voz: null },
    );
    expect(r.agenteNoProvedor).toBe("agent_123");
    const corpo = JSON.stringify(pedidos[0]?.corpo);
    expect(corpo).not.toContain("additionalProperties");
    const ferramentas = (
      (pedidos[0] as { corpo: unknown }).corpo as {
        conversation_config: { agent: { prompt: { tools: unknown[] } } };
      }
    ).conversation_config.agent.prompt.tools;
    expect(ferramentas).toHaveLength(FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL.length);
  });
});
