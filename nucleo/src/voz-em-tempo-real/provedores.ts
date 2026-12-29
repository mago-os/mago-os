/**
 * A camada trocável da voz em tempo real (M12-16, decisão 0134): cada provedor cria a conexão temporária do aparelho
 * com as instruções e as três ferramentas do modelo de voz. A chave da empresa nunca sai do servidor: o aparelho só
 * recebe a chave temporária (OpenAI), o endereço assinado (ElevenLabs) ou o token que travou a configuração (Google).
 *
 * Os pedidos seguem a documentação oficial de cada provedor em 19/12/2026; os testes usam o provedor falso, e cada
 * provedor de verdade precisa de um teste com uma chave antes de valer para os clientes.
 */
import {
  type ConexaoDeVoz,
  FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL,
  INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
  SEGUNDOS_DA_CHAVE_TEMPORARIA,
} from "@mago-os/contratos";
import { ENDERECO_DA_ELEVENLABS, ENDERECO_DO_GOOGLE, pedirJson } from "../contas-de-ia/provedores.ts";

export type ProvedorDaVoz = "compativel_openai" | "elevenlabs" | "google";

export interface ContaDaVozEmTempoReal {
  id: string;
  provedor: ProvedorDaVoz;
  endereco: string | null;
  chave: string;
  modelo: string;
  /** Na ElevenLabs, o agente "Mago OS" já criado na conta dela (nulo: ainda não). */
  agenteNoProvedor: string | null;
}

export interface Conectado {
  conexao: ConexaoDeVoz;
  /** Na ElevenLabs, o agente criado agora (para guardar e não criar de novo). */
  agenteNoProvedor?: string;
}

export class ErroDaVozEmTempoReal extends Error {}

export interface VozEmTempoReal {
  /** Cria a conexão temporária do aparelho com o provedor, com as instruções e as ferramentas fixadas. */
  conectar(
    conta: ContaDaVozEmTempoReal,
    opcoes: {
      voz: string | null /** Decisão 0147: as instruções com o nome do coordenador. */;
      instrucoes?: string;
    },
  ): Promise<Conectado>;
}

const ENDERECO_DA_OPENAI = "https://api.openai.com/v1";

function texto(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 && v.length <= 4000 ? v : null;
}

async function conectarOpenAi(
  conta: ContaDaVozEmTempoReal,
  voz: string | null,
  instrucoes = INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
): Promise<Conectado> {
  const base = (conta.endereco ?? ENDERECO_DA_OPENAI).replace(/\/+$/, "");
  const r = await pedirJson(
    `${base}/realtime/client_secrets`,
    { authorization: `Bearer ${conta.chave}` },
    {
      expires_after: { anchor: "created_at", seconds: SEGUNDOS_DA_CHAVE_TEMPORARIA },
      session: {
        type: "realtime",
        model: conta.modelo,
        instructions: instrucoes,
        tools: FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL.map((f) => ({
          type: "function",
          name: f.nome,
          description: f.descricao,
          parameters: f.parametros,
        })),
        tool_choice: "auto",
        audio: {
          // Sem língua fixa: a transcrição reconhece a língua de quem fala (pedido do Sandro, 28/12/2026).
          input: { transcription: { model: "gpt-realtime-whisper" } },
          output: { voice: voz ?? "marin" },
        },
      },
    },
  );
  if (!r.ok) throw new ErroDaVozEmTempoReal(`A OpenAI recusou a voz em tempo real. ${r.erro}`);
  const chave = texto((r.corpo as { value?: unknown } | null)?.value);
  if (!chave) throw new ErroDaVozEmTempoReal("A OpenAI não devolveu a chave temporária.");
  return { conexao: { tipo: "openai", endereco: `${base}/realtime/calls`, chave } };
}

/**
 * Os parâmetros sem "additionalProperties": o esquema de ferramentas da ElevenLabs recusa esse campo (erro 422,
 * "extra_forbidden"), que a OpenAI e o Google aceitam.
 */
export function parametrosParaElevenLabs(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(parametrosParaElevenLabs);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => k !== "additionalProperties")
      .map(([k, x]) => [k, parametrosParaElevenLabs(x)]),
  );
}

/**
 * Quanto o agente da ElevenLabs espera calado quando a pessoa para de falar. O padrão deles é 7 segundos, e a cada
 * 7 segundos de silêncio o agente puxa assunto de novo, sem fim (teste 4.20 do M12, 28/12/2026). Em 30 segundos (o
 * máximo que aceitam) ele fala bem menos, e a tela encerra a conversa depois de 2 minutos sem a pessoa falar.
 */
export const VEZ_DA_ELEVENLABS = { turn_timeout: 30 };

/** As ferramentas do navegador no formato do agente da ElevenLabs. */
function ferramentasParaElevenLabs() {
  return FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL.map((f) => ({
    type: "client",
    name: f.nome,
    description: f.descricao,
    parameters: parametrosParaElevenLabs(f.parametros),
    expects_response: true,
  }));
}

/**
 * Pedido do Sandro em 28/12/2026: a voz responde na língua de quem fala. O agente começa em português, aceita o inglês
 * e troca sozinho pela ferramenta de sistema language_detection da ElevenLabs. O prompt vai inteiro (instruções e
 * ferramentas) para o ajuste não apagar as ferramentas do agente.
 */
export const AJUSTES_DO_AGENTE_NA_ELEVENLABS = () => ({
  conversation_config: {
    turn: VEZ_DA_ELEVENLABS,
    agent: {
      language: "pt",
      prompt: {
        prompt: INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
        tools: ferramentasParaElevenLabs(),
        built_in_tools: {
          language_detection: {
            type: "system",
            name: "language_detection",
            description: "",
            params: { system_tool_type: "language_detection" },
          },
        },
      },
    },
    language_presets: { en: { overrides: {} } },
  },
});

/** O agente "Mago OS" na conta da ElevenLabs, com as ferramentas do navegador e as trocas por conversa ligadas. */
async function criarAgenteNaElevenLabs(conta: ContaDaVozEmTempoReal): Promise<string> {
  const r = await pedirJson(
    `${ENDERECO_DA_ELEVENLABS}/v1/convai/agents/create`,
    { "xi-api-key": conta.chave },
    {
      name: "Mago OS (voz em tempo real)",
      conversation_config: {
        agent: {
          first_message: "",
          language: "pt",
          prompt: {
            prompt: INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
            tools: ferramentasParaElevenLabs(),
          },
        },
        tts: { model_id: conta.modelo },
        turn: VEZ_DA_ELEVENLABS,
      },
      platform_settings: {
        auth: { enable_auth: true },
        overrides: {
          conversation_config_override: {
            agent: { prompt: { prompt: true }, first_message: true, language: true },
            tts: { voice_id: true },
          },
        },
      },
    },
  );
  if (!r.ok) throw new ErroDaVozEmTempoReal(`A ElevenLabs recusou criar o agente de voz. ${r.erro}`);
  const id = texto((r.corpo as { agent_id?: unknown } | null)?.agent_id);
  if (!id || !/^[A-Za-z0-9_-]{1,120}$/.test(id))
    throw new ErroDaVozEmTempoReal("A ElevenLabs não devolveu o agente de voz.");
  return id;
}

async function conectarElevenLabs(
  conta: ContaDaVozEmTempoReal,
  voz: string | null,
  instrucoes = INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
): Promise<Conectado> {
  const agente = conta.agenteNoProvedor ?? (await criarAgenteNaElevenLabs(conta));
  // A cada conversa, o agente recebe os ajustes de hoje (30 segundos no silêncio, a troca de língua, as instruções).
  // Se a ElevenLabs recusar, a conversa abre do mesmo jeito, com o agente como estava.
  await pedirJson(
    `${ENDERECO_DA_ELEVENLABS}/v1/convai/agents/${encodeURIComponent(agente)}`,
    { "xi-api-key": conta.chave },
    AJUSTES_DO_AGENTE_NA_ELEVENLABS(),
    undefined,
    "PATCH",
  );
  const r = await pedirJson(
    `${ENDERECO_DA_ELEVENLABS}/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agente)}`,
    { "xi-api-key": conta.chave },
  );
  if (!r.ok) throw new ErroDaVozEmTempoReal(`A ElevenLabs recusou a conversa. ${r.erro}`);
  const endereco = texto((r.corpo as { signed_url?: unknown } | null)?.signed_url);
  if (!endereco?.startsWith("wss://"))
    throw new ErroDaVozEmTempoReal("A ElevenLabs não devolveu o endereço.");
  return {
    conexao: { tipo: "elevenlabs", endereco, instrucoes, voz },
    ...(conta.agenteNoProvedor ? {} : { agenteNoProvedor: agente }),
  };
}

async function conectarGoogle(
  conta: ContaDaVozEmTempoReal,
  voz: string | null,
  instrucoes = INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
): Promise<Conectado> {
  const agora = Date.now();
  const r = await pedirJson(
    `${ENDERECO_DO_GOOGLE}/v1alpha/auth_tokens`,
    { "x-goog-api-key": conta.chave },
    {
      uses: 1,
      expireTime: new Date(agora + 30 * 60_000).toISOString(),
      newSessionExpireTime: new Date(agora + SEGUNDOS_DA_CHAVE_TEMPORARIA * 1000).toISOString(),
      liveConnectConstraints: {
        model: `models/${conta.modelo}`,
        config: {
          responseModalities: ["AUDIO"],
          systemInstruction: { parts: [{ text: instrucoes }] },
          tools: [
            {
              functionDeclarations: FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL.map((f) => ({
                name: f.nome,
                description: f.descricao,
                parameters: { type: "object", properties: f.parametros.properties },
              })),
            },
          ],
          speechConfig: {
            languageCode: "pt-BR",
            ...(voz ? { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } : {}),
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
      },
    },
  );
  if (!r.ok) throw new ErroDaVozEmTempoReal(`O Google recusou a voz em tempo real. ${r.erro}`);
  const token = texto((r.corpo as { name?: unknown } | null)?.name);
  if (!token) throw new ErroDaVozEmTempoReal("O Google não devolveu o token temporário.");
  return {
    conexao: {
      tipo: "google",
      endereco: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
      modelo: conta.modelo,
    },
  };
}

export function vozEmTempoRealDeVerdade(): VozEmTempoReal {
  return {
    conectar(conta, { voz, instrucoes }) {
      if (conta.provedor === "elevenlabs") return conectarElevenLabs(conta, voz, instrucoes);
      if (conta.provedor === "google") return conectarGoogle(conta, voz, instrucoes);
      return conectarOpenAi(conta, voz, instrucoes);
    },
  };
}

/** O provedor falso dos testes: guarda os pedidos e devolve a conexão falsa (ou falha, quando pedido). */
export function vozEmTempoRealFalsa(): VozEmTempoReal & {
  pedidos: { conta: ContaDaVozEmTempoReal; voz: string | null; instrucoes?: string }[];
  falhar: boolean;
  /** Falha só a conta com este id (a principal, para testar a reserva). */
  falharConta: string | null;
} {
  const f = {
    pedidos: [] as { conta: ContaDaVozEmTempoReal; voz: string | null; instrucoes?: string }[],
    falhar: false,
    falharConta: null as string | null,
    async conectar(
      conta: ContaDaVozEmTempoReal,
      { voz, instrucoes }: { voz: string | null; instrucoes?: string },
    ): Promise<Conectado> {
      f.pedidos.push({ conta, voz, ...(instrucoes ? { instrucoes } : {}) });
      if (f.falhar || f.falharConta === conta.id) throw new ErroDaVozEmTempoReal("O provedor de voz falhou.");
      return {
        conexao: { tipo: "falso" },
        ...(conta.provedor === "elevenlabs" && !conta.agenteNoProvedor
          ? { agenteNoProvedor: "agente_falso" }
          : {}),
      };
    },
  };
  return f;
}
