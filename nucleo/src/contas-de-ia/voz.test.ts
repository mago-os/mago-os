import { afterEach, describe, expect, it, vi } from "vitest";
import { provedoresDeVerdade } from "./provedores.ts";
import { faladorDeVerdade } from "./voz.ts";

/** A ElevenLabs (M12-14, decisão 0132): o pedido de fala, as vozes da conta e o teste da chave, sem rede. */
describe("voz pela ElevenLabs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fala pelo text-to-speech com a chave no xi-api-key, em opus e com a velocidade até 1,2", async () => {
    const fetch = vi.fn(async () => new Response(Buffer.alloc(500, 1), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const audio = await faladorDeVerdade("producao").falar({
      provedor: "elevenlabs",
      endereco: null,
      chave: "xi-chave",
      modelo: "eleven_flash_v2_5",
      voz: "vozDaBia01",
      velocidade: 1.5,
      texto: "Oi",
    });
    expect(audio.mime).toBe("audio/ogg");
    const [url, pedido] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.elevenlabs.io/v1/text-to-speech/vozDaBia01?output_format=opus_48000_64");
    expect(pedido.headers).toMatchObject({ "xi-api-key": "xi-chave" });
    expect(JSON.parse(String(pedido.body))).toEqual({
      text: "Oi",
      model_id: "eleven_flash_v2_5",
      voice_settings: { speed: 1.2 },
    });
  });

  it("a amostra da tela vem em MP3, que todo navegador toca", async () => {
    const fetch = vi.fn(async () => new Response(Buffer.alloc(500, 1), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const base = {
      endereco: null,
      chave: "k",
      voz: "vozDaBia01",
      velocidade: 1,
      texto: "Oi",
      formato: "mp3" as const,
    };
    const daElevenLabs = await faladorDeVerdade("producao").falar({
      ...base,
      provedor: "elevenlabs",
      modelo: "eleven_flash_v2_5",
    });
    expect(daElevenLabs.mime).toBe("audio/mpeg");
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toContain("output_format=mp3_44100_128");
    const daOpenAi = await faladorDeVerdade("producao", async () => ["8.8.8.8"]).falar({
      ...base,
      provedor: "compativel_openai",
      endereco: "https://api.openai.com/v1",
      modelo: "gpt-4o-mini-tts",
      voz: "coral",
    });
    expect(daOpenAi.mime).toBe("audio/mpeg");
    const [, pedido] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(String(pedido.body)).response_format).toBe("mp3");
  });

  it("explica em português a voz de plano pago da ElevenLabs e a chave recusada", async () => {
    const pedido = {
      provedor: "elevenlabs" as const,
      endereco: null,
      chave: "k",
      modelo: "eleven_flash_v2_5",
      voz: "vozDaBia01",
      velocidade: 1,
      texto: "Oi",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          {
            detail: {
              code: "paid_plan_required",
              message: "Free users cannot use library voices via the API.",
            },
          },
          { status: 402 },
        ),
      ),
    );
    await expect(faladorDeVerdade("producao").falar(pedido)).rejects.toThrow(/plano pago da ElevenLabs/);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ detail: { message: "invalid" } }, { status: 401 })),
    );
    await expect(faladorDeVerdade("producao").falar(pedido)).rejects.toThrow(/recusou a chave/);
  });

  it("recusa uma voz com caracteres estranhos antes de chamar o provedor", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(
      faladorDeVerdade("producao").falar({
        provedor: "elevenlabs",
        endereco: null,
        chave: "xi-chave",
        modelo: "eleven_flash_v2_5",
        voz: "../../v1/user",
        velocidade: 1,
        texto: "Oi",
      }),
    ).rejects.toThrow("não existe");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("lista as vozes da conta e descarta as de id estranho", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              voices: [
                { voice_id: "abc123", name: "Bia" },
                { voice_id: "../x", name: "Ruim" },
                { voice_id: "def456" },
              ],
            }),
            { status: 200 },
          ),
      ),
    );
    const vozes = await faladorDeVerdade("producao").vozes({
      provedor: "elevenlabs",
      endereco: null,
      chave: "xi-chave",
      modelo: "eleven_flash_v2_5",
    });
    expect(vozes).toEqual([
      { id: "abc123", nome: "Bia" },
      { id: "def456", nome: "def456" },
    ]);
  });

  it("o teste da chave confere a lista de modelos e não traz modelos para os agentes", async () => {
    const fetch = vi.fn(
      async () => new Response(JSON.stringify([{ model_id: "eleven_flash_v2_5" }]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);
    const r = await provedoresDeVerdade("producao").testar({
      provedor: "elevenlabs",
      credencial: "chave_de_api",
      endereco: null,
      chave: "xi-chave",
    });
    expect(r).toEqual({ ok: true, modelos: [] });
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("https://api.elevenlabs.io/v1/models");
  });
});
