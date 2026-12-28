import { FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL } from "@mago-os/contratos";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AJUSTES_DO_AGENTE_NA_ELEVENLABS,
  parametrosParaElevenLabs,
  vozEmTempoRealDeVerdade,
} from "./provedores.ts";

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
    expect(
      ((pedidos[0] as { corpo: unknown }).corpo as { conversation_config: { turn: unknown } })
        .conversation_config.turn,
    ).toEqual({ turn_timeout: 30 });
    // Logo depois de criar, o agente recebe a troca de língua.
    expect(pedidos[1]).toMatchObject({
      url: expect.stringContaining("/v1/convai/agents/agent_123"),
      corpo: AJUSTES_DO_AGENTE_NA_ELEVENLABS(),
    });
  });

  it("no agente que já existe, ajusta a espera no silêncio e a troca de língua antes de abrir a conversa", async () => {
    const pedidos: { url: string; metodo: string; corpo: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        pedidos.push({
          url,
          metodo: init?.method ?? "GET",
          corpo: init?.body ? JSON.parse(String(init.body)) : null,
        });
        if (init?.method === "PATCH") return new Response("recusado", { status: 500 });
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
        agenteNoProvedor: "agent_antigo",
      },
      { voz: null },
    );
    expect(pedidos[0]).toMatchObject({
      metodo: "PATCH",
      url: expect.stringContaining("/v1/convai/agents/agent_antigo"),
      corpo: {
        conversation_config: {
          turn: { turn_timeout: 30 },
          agent: {
            language: "pt",
            prompt: {
              built_in_tools: {
                language_detection: { type: "system", params: { system_tool_type: "language_detection" } },
              },
            },
          },
          language_presets: { en: { overrides: {} } },
        },
      },
    });
    // O ajuste leva as ferramentas junto, para não apagá-las do agente.
    const ajuste = (
      pedidos[0] as { corpo: { conversation_config: { agent: { prompt: { tools: unknown[] } } } } }
    ).corpo;
    expect(ajuste.conversation_config.agent.prompt.tools).toHaveLength(
      FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL.length,
    );
    // Mesmo com a ElevenLabs recusando o ajuste, a conversa abre.
    expect(r.conexao).toMatchObject({ tipo: "elevenlabs" });
  });
});
