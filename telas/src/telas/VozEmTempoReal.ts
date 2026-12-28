/**
 * A voz em tempo real na conversa falada (M12-16, decisão 0134): o aparelho conversa direto com o provedor de voz
 * (OpenAI por WebRTC, ElevenLabs e Google por WebSocket) pela conexão temporária que o núcleo abriu. O modelo de voz só
 * conversa: os pedidos vão ao coordenador pelas três ferramentas (pedir_ao_coordenador, confirmar_acao e
 * cancelar_acao), que a tela atende com as rotas da conversa de sempre.
 *
 * A cada minuto a tela avisa o núcleo (que conta o minuto e pode encerrar no limite). Aos 15 minutos abre outra sessão,
 * e com 1 minuto sem fala encerra. Qualquer falha encerra a conversa falada, e a conversa segue por escrito
 * (decisão 0141: a voz do aparelho saiu).
 */
import {
  ACABOU_O_LIMITE_DA_VOZ,
  CONTINUE_POR_ESCRITO,
  type ConexaoDeVoz,
  type FerramentaDaVoz,
  MINUTOS_SEM_FALA,
  type MinutoDaSessao,
  type SessaoDeVoz,
} from "@mago-os/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { medirFluxo, medirVolume } from "@/componentes/nivel-da-voz";
import { pedir } from "@/tarefas";
import { eFala } from "./fala.ts";

export type EstadoDoTempoReal = "desligado" | "conectando" | "ouvindo" | "falando" | "esperando";

/** O que a tela faz com cada ferramenta: devolve o texto que o modelo de voz vai resumir em fala. */
export type AtenderFerramenta = (nome: FerramentaDaVoz, args: Record<string, unknown>) => Promise<string>;

/** Por que a voz em tempo real terminou (a tela mostra o motivo, e a conversa segue por escrito). */
export interface FimDoTempoReal {
  motivo: string;
}

interface Ligacao {
  fechar(): void;
}

interface Ganchos {
  estado(e: EstadoDoTempoReal): void;
  ouviu(texto: string): void;
  falou(texto: string): void;
  ferramenta: AtenderFerramenta;
  falhou(motivo: string): void;
}

const NOMES: readonly string[] = ["pedir_ao_coordenador", "confirmar_acao", "cancelar_acao"];

async function rodar(g: Ganchos, nome: string, args: unknown): Promise<string> {
  if (!NOMES.includes(nome)) return "Ferramenta desconhecida.";
  if (nome === "pedir_ao_coordenador" && !eFala(String((args as { texto?: unknown } | null)?.texto ?? "")))
    return "A pessoa não disse nada. Fique em silêncio e espere ela falar.";
  g.estado("esperando");
  try {
    const r = await g.ferramenta(nome as FerramentaDaVoz, (args ?? {}) as Record<string, unknown>);
    return r || "Feito. Os detalhes estão na tela.";
  } catch {
    return "Não deu para falar com o coordenador agora. Peça de novo.";
  }
}

// Áudio por WebSocket (ElevenLabs e Google): o microfone em PCM 16 bits a 16 kHz, a fala do modelo tocada em fila.

function emBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let texto = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
}

function deBase64(b64: string): Float32Array<ArrayBuffer> {
  const bin = atob(b64);
  const n = Math.floor(bin.length / 2);
  const saida = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    if (v >= 0x8000) v -= 0x10000;
    saida[i] = v / 0x8000;
  }
  return saida;
}

/** O motivo que o provedor deu ao fechar a ligação (código e texto), para a pessoa e o suporte saberem o que houve. */
export function motivoDoFechamento(quem: string, e: CloseEvent): string {
  // A ElevenLabs fecha com 3000 ("agent not available") quando a conta fica sem créditos (teste 4.20 do M12).
  if (quem === "A ElevenLabs" && e.code === 3000)
    return "A ElevenLabs recusou a conversa: os créditos da conta podem ter acabado. Confira o painel da ElevenLabs.";
  const texto = e.reason?.trim();
  return texto
    ? `${quem} encerrou a conversa: ${texto.slice(0, 200)} (código ${e.code}).`
    : `${quem} encerrou a conversa (código ${e.code}).`;
}

/** Por que a ligação não abriu, em português: o microfone, o navegador ou a mensagem do erro. */
export function motivoDaFalha(erro: unknown): string {
  const nome = erro instanceof DOMException || erro instanceof Error ? erro.name : "";
  if (nome === "NotAllowedError")
    return "O navegador não deixou usar o microfone. Libere o microfone para este site.";
  if (nome === "NotFoundError") return "Nenhum microfone encontrado neste aparelho.";
  if (nome === "NotReadableError") return "O microfone está em uso por outro programa ou aba.";
  if (nome === "NotSupportedError")
    return `Este navegador não aceitou o áudio da voz em tempo real (${(erro as Error).message.slice(0, 160)}).`;
  const mensagem = erro instanceof Error ? erro.message : "";
  return mensagem ? mensagem.slice(0, 240) : "A voz em tempo real não conectou.";
}

/**
 * Espera o provedor dizer que a conversa está pronta, com um teto. O áudio mandado antes disso a ElevenLabs e o Google
 * jogam fora, e a primeira frase da pessoa se perdia (teste 4.23 do M12, 28/12/2026).
 */
function prontoOuTempo(pronto: Promise<void>, ms = 5000): Promise<void> {
  return Promise.race([pronto, new Promise<void>((r) => setTimeout(r, ms))]);
}

async function microfoneEmPcm(stream: MediaStream, enviar: (b64: string) => void) {
  const ctx = new AudioContext({ sampleRate: 16_000 });
  const fonte = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  const mudo = ctx.createGain();
  mudo.gain.value = 0;
  proc.onaudioprocess = (e) => {
    const f = e.inputBuffer.getChannelData(0);
    const pcm = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i] ?? 0)) * 0x7fff;
    enviar(emBase64(pcm));
  };
  fonte.connect(proc);
  proc.connect(mudo);
  mudo.connect(ctx.destination);
  return () => {
    proc.onaudioprocess = null;
    fonte.disconnect();
    proc.disconnect();
    void ctx.close();
  };
}

function tocador(aoTerminar: () => void) {
  const ctx = new AudioContext();
  // M12-18: o rosto acompanha o volume do que toca.
  const saida = ctx.createGain();
  saida.connect(ctx.destination);
  const pararDeMedir = medirVolume(ctx, saida, "saida");
  let proximo = 0;
  const tocando = new Set<AudioBufferSourceNode>();
  return {
    tocar(b64: string, taxa: number) {
      const dados = deBase64(b64);
      if (dados.length === 0) return;
      const buf = ctx.createBuffer(1, dados.length, taxa);
      buf.copyToChannel(dados, 0);
      const fonte = ctx.createBufferSource();
      fonte.buffer = buf;
      fonte.connect(saida);
      const quando = Math.max(proximo, ctx.currentTime);
      fonte.start(quando);
      proximo = quando + buf.duration;
      tocando.add(fonte);
      fonte.onended = () => {
        tocando.delete(fonte);
        if (tocando.size === 0) aoTerminar();
      };
    },
    parar() {
      for (const f of tocando) f.stop();
      tocando.clear();
      proximo = 0;
    },
    fechar() {
      this.parar();
      pararDeMedir();
      void ctx.close();
    },
  };
}

async function ligarOpenAi(
  c: Extract<ConexaoDeVoz, { tipo: "openai" }>,
  mic: MediaStream,
  g: Ganchos,
): Promise<Ligacao> {
  const pc = new RTCPeerConnection();
  const som = new Audio();
  som.autoplay = true;
  let pararDeMedir = () => {};
  pc.ontrack = (e) => {
    som.srcObject = e.streams[0] ?? null;
    // M12-18: o rosto acompanha o volume da voz que chega.
    pararDeMedir();
    if (e.streams[0]) pararDeMedir = medirFluxo(e.streams[0], "saida");
  };
  for (const t of mic.getAudioTracks()) pc.addTrack(t, mic);
  const canal = pc.createDataChannel("oai-events");
  const mandar = (o: unknown) => {
    if (canal.readyState === "open") canal.send(JSON.stringify(o));
  };
  canal.onmessage = (m) => {
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(String(m.data)) as Record<string, unknown>;
    } catch {
      return;
    }
    const tipo = e.type;
    if (tipo === "output_audio_buffer.started") g.estado("falando");
    else if (tipo === "output_audio_buffer.stopped" || tipo === "input_audio_buffer.speech_started")
      g.estado("ouvindo");
    else if (tipo === "conversation.item.input_audio_transcription.completed")
      g.ouviu(String(e.transcript ?? ""));
    else if (tipo === "response.output_audio_transcript.done") g.falou(String(e.transcript ?? ""));
    else if (tipo === "response.function_call_arguments.done") {
      let args: unknown = {};
      try {
        args = JSON.parse(String(e.arguments ?? "{}"));
      } catch {
        // Sem argumentos.
      }
      void rodar(g, String(e.name), args).then((saida) => {
        mandar({
          type: "conversation.item.create",
          item: { type: "function_call_output", call_id: e.call_id, output: saida },
        });
        mandar({ type: "response.create" });
      });
    } else if (tipo === "error") {
      const detalhe = String((e.error as { message?: unknown } | undefined)?.message ?? "").slice(0, 200);
      g.falhou(
        detalhe
          ? `A OpenAI encerrou a voz em tempo real: ${detalhe}.`
          : "A OpenAI encerrou a voz em tempo real.",
      );
    }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") g.falhou("A conexão com a OpenAI caiu.");
  };
  const oferta = await pc.createOffer();
  await pc.setLocalDescription(oferta);
  const r = await fetch(c.endereco, {
    method: "POST",
    body: oferta.sdp ?? "",
    headers: { authorization: `Bearer ${c.chave}`, "content-type": "application/sdp" },
  });
  if (!r.ok) {
    pc.close();
    throw new Error("A OpenAI recusou a conexão.");
  }
  await pc.setRemoteDescription({ type: "answer", sdp: await r.text() });
  g.estado("ouvindo");
  return {
    fechar() {
      canal.close();
      pc.close();
      pararDeMedir();
      som.srcObject = null;
    },
  };
}

async function textoDaMensagem(m: MessageEvent): Promise<string> {
  return typeof m.data === "string" ? m.data : m.data instanceof Blob ? m.data.text() : "";
}

async function ligarElevenLabs(
  c: Extract<ConexaoDeVoz, { tipo: "elevenlabs" }>,
  mic: MediaStream,
  g: Ganchos,
): Promise<Ligacao> {
  const ws = new WebSocket(c.endereco);
  const som = tocador(() => g.estado("ouvindo"));
  let taxa = 16_000;
  let pararMic: (() => void) | null = null;
  const mandar = (o: unknown) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
  };
  await new Promise<void>((pronto, falha) => {
    ws.onopen = () => pronto();
    ws.onerror = () => falha(new Error("A ElevenLabs não abriu a conversa."));
    ws.onclose = (e) => falha(new Error(motivoDoFechamento("A ElevenLabs", e)));
  });
  let iniciou = () => {};
  const conversaPronta = new Promise<void>((r) => {
    iniciou = r;
  });
  mandar({
    type: "conversation_initiation_client_data",
    conversation_config_override: {
      // Sem fixar a língua: o agente começa em português e troca para a de quem fala.
      agent: { prompt: { prompt: c.instrucoes }, first_message: "" },
      ...(c.voz ? { tts: { voice_id: c.voz } } : {}),
    },
  });
  ws.onmessage = async (m) => {
    let e: Record<string, Record<string, unknown> | string | undefined>;
    try {
      e = JSON.parse(await textoDaMensagem(m));
    } catch {
      return;
    }
    const corpo = (k: string) => (e[k] ?? {}) as Record<string, unknown>;
    switch (e.type) {
      case "conversation_initiation_metadata": {
        const formato = String(
          corpo("conversation_initiation_metadata_event").agent_output_audio_format ?? "",
        );
        const n = Number(/pcm_(\d+)/.exec(formato)?.[1]);
        if (n) taxa = n;
        iniciou();
        break;
      }
      case "audio":
        g.estado("falando");
        som.tocar(String(corpo("audio_event").audio_base_64 ?? ""), taxa);
        break;
      case "interruption":
        som.parar();
        g.estado("ouvindo");
        break;
      case "ping":
        mandar({ type: "pong", event_id: corpo("ping_event").event_id });
        break;
      case "user_transcript":
        g.ouviu(String(corpo("user_transcription_event").user_transcript ?? ""));
        break;
      case "agent_response":
        g.falou(String(corpo("agent_response_event").agent_response ?? ""));
        break;
      case "client_tool_call": {
        const t = corpo("client_tool_call");
        const saida = await rodar(g, String(t.tool_name), t.parameters);
        mandar({ type: "client_tool_result", tool_call_id: t.tool_call_id, result: saida, is_error: false });
        break;
      }
    }
  };
  ws.onclose = (e) => g.falhou(motivoDoFechamento("A ElevenLabs", e));
  await prontoOuTempo(conversaPronta);
  pararMic = await microfoneEmPcm(mic, (b64) => mandar({ user_audio_chunk: b64 }));
  g.estado("ouvindo");
  return {
    fechar() {
      ws.onclose = null;
      pararMic?.();
      som.fechar();
      ws.close();
    },
  };
}

async function ligarGoogle(
  c: Extract<ConexaoDeVoz, { tipo: "google" }>,
  mic: MediaStream,
  g: Ganchos,
): Promise<Ligacao> {
  const ws = new WebSocket(c.endereco);
  const som = tocador(() => g.estado("ouvindo"));
  let pararMic: (() => void) | null = null;
  const mandar = (o: unknown) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
  };
  await new Promise<void>((pronto, falha) => {
    ws.onopen = () => pronto();
    ws.onerror = () => falha(new Error("O Google não abriu a conversa."));
    ws.onclose = (e) => falha(new Error(motivoDoFechamento("O Google", e)));
  });
  // A configuração (instruções, ferramentas e voz) foi travada pelo token: aqui vai só o modelo.
  let iniciou = () => {};
  const conversaPronta = new Promise<void>((r) => {
    iniciou = r;
  });
  mandar({ setup: { model: `models/${c.modelo}` } });
  ws.onmessage = async (m) => {
    let e: Record<string, Record<string, unknown> | undefined>;
    try {
      e = JSON.parse(await textoDaMensagem(m));
    } catch {
      return;
    }
    if (e.setupComplete) iniciou();
    const conteudo = e.serverContent as
      | {
          modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
          interrupted?: boolean;
          inputTranscription?: { text?: string };
          outputTranscription?: { text?: string };
        }
      | undefined;
    if (conteudo?.interrupted) {
      som.parar();
      g.estado("ouvindo");
    }
    for (const p of conteudo?.modelTurn?.parts ?? []) {
      if (!p.inlineData?.data) continue;
      const taxa = Number(/rate=(\d+)/.exec(p.inlineData.mimeType ?? "")?.[1]) || 24_000;
      g.estado("falando");
      som.tocar(p.inlineData.data, taxa);
    }
    if (conteudo?.inputTranscription?.text) g.ouviu(conteudo.inputTranscription.text);
    if (conteudo?.outputTranscription?.text) g.falou(conteudo.outputTranscription.text);
    const chamadas = (
      e.toolCall as { functionCalls?: { id: string; name: string; args?: unknown }[] } | undefined
    )?.functionCalls;
    if (chamadas?.length) {
      const respostas = [];
      for (const f of chamadas)
        respostas.push({ id: f.id, name: f.name, response: { resultado: await rodar(g, f.name, f.args) } });
      mandar({ toolResponse: { functionResponses: respostas } });
    }
  };
  ws.onclose = (e) => g.falhou(motivoDoFechamento("O Google", e));
  await prontoOuTempo(conversaPronta);
  pararMic = await microfoneEmPcm(mic, (b64) =>
    mandar({ realtimeInput: { audio: { data: b64, mimeType: "audio/pcm;rate=16000" } } }),
  );
  g.estado("ouvindo");
  return {
    fechar() {
      ws.onclose = null;
      pararMic?.();
      som.fechar();
      ws.close();
    },
  };
}

/**
 * O provedor falso (só nos testes de tela): sem áudio. A página chama as ferramentas por window.__vozFalsa, como o
 * modelo de voz faria.
 */
function ligarFalso(g: Ganchos): Ligacao {
  const w = window as unknown as { __vozFalsa?: unknown };
  w.__vozFalsa = {
    ouvir: (texto: string) => g.ouviu(texto),
    // O provedor fecha a conversa no navegador, como a ElevenLabs sem créditos.
    fechar: (motivo: string) => g.falhou(motivo),
    chamar: (nome: string, args: unknown) => rodar(g, nome, args).then((s) => (g.estado("ouvindo"), s)),
  };
  g.estado("ouvindo");
  return {
    fechar() {
      w.__vozFalsa = undefined;
    },
  };
}

export function useVozEmTempoReal(o: {
  ferramenta: AtenderFerramenta;
  aoTerminar(fim: FimDoTempoReal): void;
}) {
  const [estado, setEstado] = useState<EstadoDoTempoReal>("desligado");
  const [transcricao, setTranscricao] = useState("");
  const estadoRef = useRef<EstadoDoTempoReal>("desligado");
  const sessao = useRef<SessaoDeVoz | null>(null);
  const ligacao = useRef<Ligacao | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const pararDeMedirOMic = useRef<() => void>(() => {});
  const relogio = useRef<number | null>(null);
  const vigiaDoSilencio = useRef<number | null>(null);
  const ultimaFala = useRef(Date.now());
  const ganchos = useRef(o);
  ganchos.current = o;

  const mudar = useCallback((e: EstadoDoTempoReal) => {
    estadoRef.current = e;
    setEstado(e);
  }, []);

  const soltar = useCallback(() => {
    if (relogio.current) window.clearInterval(relogio.current);
    relogio.current = null;
    if (vigiaDoSilencio.current) window.clearInterval(vigiaDoSilencio.current);
    vigiaDoSilencio.current = null;
    ligacao.current?.fechar();
    ligacao.current = null;
    pararDeMedirOMic.current();
    pararDeMedirOMic.current = () => {};
    for (const t of mic.current?.getTracks() ?? []) t.stop();
    mic.current = null;
  }, []);

  const encerrar = useCallback(
    async (motivo: "pessoa_encerrou" | "sem_fala" | "terminou_o_tempo" | "falhou") => {
      const s = sessao.current;
      sessao.current = null;
      soltar();
      mudar("desligado");
      setTranscricao("");
      if (s) await pedir("POST", `/voz/sessoes/${encodeURIComponent(s.id)}/encerrar`, { motivo });
    },
    [mudar, soltar],
  );

  const terminar = useCallback(
    (fim: FimDoTempoReal, motivo: "pessoa_encerrou" | "sem_fala" | "falhou") => {
      if (estadoRef.current === "desligado") return;
      void encerrar(motivo);
      ganchos.current.aoTerminar(fim);
    },
    [encerrar],
  );

  /**
   * Abre a sessão. Com `reserva`: a principal abriu, mas o provedor fechou a conversa no navegador antes da primeira
   * fala (como a ElevenLabs sem créditos); pede só a reserva. Sem reserva, mostra o motivo da principal.
   */
  const abrir = useCallback(
    async (reserva?: { motivo: string }): Promise<boolean> => {
      const r = await pedir<SessaoDeVoz>("POST", "/voz/sessoes", reserva ? { reserva } : undefined);
      if (!r.ok || !r.dados) {
        terminar(
          {
            motivo:
              reserva && r.codigo === "SEM_RESERVA"
                ? `${reserva.motivo} ${CONTINUE_POR_ESCRITO}`
                : (r.mensagem ?? `Sem voz em tempo real agora. ${CONTINUE_POR_ESCRITO}`),
          },
          "falhou",
        );
        return false;
      }
      const s = r.dados;
      sessao.current = s;
      // Houve conversa (a pessoa falou, o agente respondeu ou chamou uma ferramenta)? Antes disso, se o provedor fechar,
      // tenta a reserva uma vez; depois, a falha no meio da conversa não troca de conta (decisão 0141).
      let conversou = false;
      const tentarAReserva = async (motivo: string) => {
        ligacao.current?.fechar();
        ligacao.current = null;
        sessao.current = null;
        await pedir("POST", `/voz/sessoes/${encodeURIComponent(s.id)}/encerrar`, { motivo: "falhou" });
        if (estadoRef.current !== "desligado") await abrir({ motivo });
      };
      const g: Ganchos = {
        estado: (e) => {
          if (estadoRef.current !== "desligado") mudar(e);
        },
        // Só a fala da pessoa conta: o agente puxando assunto no silêncio não segura a conversa aberta.
        ouviu: (t) => {
          if (!eFala(t)) return;
          conversou = true;
          ultimaFala.current = Date.now();
          setTranscricao(t.trim());
        },
        falou: () => {
          conversou = true;
        },
        ferramenta: (nome, args) => {
          conversou = true;
          ultimaFala.current = Date.now();
          return ganchos.current.ferramenta(nome, args);
        },
        falhou: (motivo) => {
          if (!conversou && !reserva) return void tentarAReserva(motivo);
          terminar({ motivo: `${motivo} ${CONTINUE_POR_ESCRITO}` }, "falhou");
        },
      };
      try {
        const c = s.conexao;
        if (c.tipo === "falso") ligacao.current = ligarFalso(g);
        else {
          mic.current ??= await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          // M12-18: o rosto acompanha o volume de quem fala.
          pararDeMedirOMic.current();
          pararDeMedirOMic.current = medirFluxo(mic.current, "entrada");
          ligacao.current =
            c.tipo === "openai"
              ? await ligarOpenAi(c, mic.current, g)
              : c.tipo === "elevenlabs"
                ? await ligarElevenLabs(c, mic.current, g)
                : await ligarGoogle(c, mic.current, g);
        }
      } catch (erro) {
        // O provedor recusou no navegador (não o microfone nem o navegador): tenta a reserva uma vez.
        if (!reserva && !(erro instanceof DOMException)) {
          await tentarAReserva(motivoDaFalha(erro));
          return sessao.current !== null;
        }
        // O motivo exato (microfone, navegador ou provedor) aparece na tela, e não só "não conectou".
        terminar({ motivo: `${motivoDaFalha(erro)} ${CONTINUE_POR_ESCRITO}` }, "falhou");
        return false;
      }
      return true;
    },
    [mudar, terminar],
  );

  const ligar = useCallback(async () => {
    if (estadoRef.current !== "desligado") return;
    mudar("conectando");
    ultimaFala.current = Date.now();
    if (!(await abrir())) return;
    // O silêncio é conferido a cada 5 segundos (e não só no aviso de cada minuto), para fechar perto do minuto certo.
    vigiaDoSilencio.current = window.setInterval(() => {
      if (!sessao.current || estadoRef.current === "desligado") return;
      if (Date.now() - ultimaFala.current > MINUTOS_SEM_FALA * 60_000)
        terminar({ motivo: "A conversa falada foi encerrada depois de 1 minuto sem fala." }, "sem_fala");
    }, 5_000);
    relogio.current = window.setInterval(async () => {
      const s = sessao.current;
      if (!s || estadoRef.current === "desligado") return;
      const r = await pedir<MinutoDaSessao>("POST", `/voz/sessoes/${encodeURIComponent(s.id)}/minuto`);
      if (!r.ok || !r.dados || r.dados.continua) return;
      // Passou dos 15 minutos: abre outra sessão e continua. No limite: segue por escrito.
      if (Date.now() >= Date.parse(s.terminaEm) - 5_000 && !/limite/.test(r.dados.motivo ?? "")) {
        ligacao.current?.fechar();
        ligacao.current = null;
        sessao.current = null;
        await pedir("POST", `/voz/sessoes/${encodeURIComponent(s.id)}/encerrar`, {
          motivo: "terminou_o_tempo",
        });
        await abrir();
        return;
      }
      terminar(
        {
          motivo: /limite/.test(r.dados.motivo ?? "")
            ? ACABOU_O_LIMITE_DA_VOZ
            : `${r.dados.motivo ?? "A voz em tempo real terminou."} ${CONTINUE_POR_ESCRITO}`,
        },
        "falhou",
      );
    }, 60_000);
  }, [abrir, mudar, terminar]);

  const desligar = useCallback(() => {
    if (estadoRef.current === "desligado") return;
    void encerrar("pessoa_encerrou");
  }, [encerrar]);

  useEffect(
    () => () => {
      if (estadoRef.current !== "desligado") void encerrar("pessoa_encerrou");
    },
    [encerrar],
  );

  return { estado, ligada: estado !== "desligado", transcricao, ligar, desligar };
}
