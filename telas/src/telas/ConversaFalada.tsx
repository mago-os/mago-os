/**
 * A conversa falada com o coordenador (M12-15, decisão 0133): o reconhecimento e a fala do próprio aparelho
 * (navegador), grátis. Ao núcleo vai só o texto reconhecido. Enquanto fala, o aparelho continua ouvindo: duas palavras
 * que não estão no que ele está falando, ou uma resposta curta toda nova ("sim"), param a fala (o eco do alto-falante
 * não para), e o toque sempre para.
 */
import { AVISO_DO_RECONHECIMENTO, type ConfirmacaoDeVoz } from "@mago-os/contratos";
import { Check, Mic, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { pulsar } from "@/componentes/nivel-da-voz";
import { Button } from "@/componentes/ui/button";

/** O mínimo do reconhecimento de fala do navegador (o Chrome ainda usa o nome com webkit). */
interface ResultadoDaFala {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface EventoDaFala {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [i: number]: ResultadoDaFala };
}
interface Reconhecedor {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: EventoDaFala) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type ClasseDoReconhecedor = new () => Reconhecedor;

function classeDoReconhecedor(): ClasseDoReconhecedor | null {
  const w = window as unknown as {
    SpeechRecognition?: ClasseDoReconhecedor;
    webkitSpeechRecognition?: ClasseDoReconhecedor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const NAO_RECONHECE_FALA = "Este navegador não reconhece fala. Use o Chrome, o Edge ou o Safari.";
const SEM_MICROFONE =
  "O microfone está bloqueado para o Mago OS. Libere nas configurações do navegador (o cadeado ao lado do endereço) e tente de novo.";
const CHAVE_DO_AVISO = "mago.conversaFalada.avisoAceito";

export type EstadoDaFala = "desligado" | "ouvindo" | "falando" | "esperando";

const palavras = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** A voz em português do Brasil do aparelho (a primeira que ele tiver). */
function vozEmPortugues(): SpeechSynthesisVoice | null {
  const vozes = window.speechSynthesis?.getVoices() ?? [];
  return (
    vozes.find((v) => v.lang.toLowerCase().replace("_", "-") === "pt-br") ??
    vozes.find((v) => v.lang.toLowerCase().startsWith("pt")) ??
    null
  );
}

export function useConversaFalada(aoOuvir: (texto: string) => void) {
  const [estado, setEstado] = useState<EstadoDaFala>("desligado");
  const [parcial, setParcial] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const estadoRef = useRef<EstadoDaFala>("desligado");
  const reconhecedor = useRef<Reconhecedor | null>(null);
  const falaAtual = useRef<Set<string>>(new Set());
  const aoOuvirRef = useRef(aoOuvir);
  aoOuvirRef.current = aoOuvir;
  const suportado = typeof window !== "undefined" && classeDoReconhecedor() !== null;

  const mudar = useCallback((e: EstadoDaFala) => {
    estadoRef.current = e;
    setEstado(e);
  }, []);

  const pararDeFalar = useCallback(() => {
    window.speechSynthesis?.cancel();
    falaAtual.current = new Set();
    if (estadoRef.current === "falando") mudar("ouvindo");
  }, [mudar]);

  const desligar = useCallback(() => {
    estadoRef.current = "desligado";
    const r = reconhecedor.current;
    reconhecedor.current = null;
    if (r) {
      r.onend = null;
      r.abort();
    }
    window.speechSynthesis?.cancel();
    setParcial("");
    mudar("desligado");
  }, [mudar]);

  const ligar = useCallback(() => {
    const Classe = classeDoReconhecedor();
    if (!Classe) return setErro(NAO_RECONHECE_FALA);
    setErro(null);
    const r = new Classe();
    r.lang = "pt-BR";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      const ultimo = e.results[e.results.length - 1];
      if (!ultimo) return;
      const texto = ultimo[0].transcript.trim();
      if (!texto) return;
      if (estadoRef.current === "falando") {
        // Interrupção: só conta o que não é a própria fala (o eco do alto-falante).
        const ditas = palavras(texto);
        const novas = ditas.filter((p) => !falaAtual.current.has(p));
        // Duas palavras novas, ou uma resposta curta inteira nova ("sim", "não", "para").
        const curtaNova = ultimo.isFinal && novas.length > 0 && novas.length === ditas.length;
        if (novas.length < 2 && !curtaNova) return;
        window.speechSynthesis?.cancel();
        falaAtual.current = new Set();
        mudar("ouvindo");
      }
      if (estadoRef.current !== "ouvindo") return;
      // M12-18: cada pedaço de fala ouvido mexe o rosto.
      pulsar();
      if (!ultimo.isFinal) return setParcial(texto);
      setParcial("");
      aoOuvirRef.current(texto);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setErro(SEM_MICROFONE);
        desligar();
      } else if (e.error === "language-not-supported") {
        setErro(NAO_RECONHECE_FALA);
        desligar();
      }
      // Silêncio ou interrupção do próprio navegador: o fim recomeça.
    };
    r.onend = () => {
      // O navegador para de ouvir depois de um silêncio: com a conversa ligada, volta a ouvir.
      if (estadoRef.current !== "desligado" && reconhecedor.current === r)
        window.setTimeout(() => {
          if (reconhecedor.current === r)
            try {
              r.start();
            } catch {
              // Já estava ouvindo.
            }
        }, 250);
    };
    reconhecedor.current = r;
    mudar("ouvindo");
    try {
      r.start();
    } catch {
      setErro(NAO_RECONHECE_FALA);
      desligar();
    }
  }, [desligar, mudar]);

  /** Fala o texto com a voz do aparelho; termina quando acaba ou é interrompida. */
  const falar = useCallback(
    (texto: string) =>
      new Promise<void>((pronto) => {
        const sintese = window.speechSynthesis;
        if (!sintese || estadoRef.current === "desligado" || !texto.trim()) return pronto();
        sintese.cancel();
        const fala = new SpeechSynthesisUtterance(texto);
        fala.lang = "pt-BR";
        const voz = vozEmPortugues();
        if (voz) fala.voice = voz;
        falaAtual.current = new Set(palavras(texto));
        const fim = () => {
          falaAtual.current = new Set();
          if (estadoRef.current === "falando") mudar("ouvindo");
          pronto();
        };
        fala.onend = fim;
        fala.onerror = fim;
        // M12-18: a boca do rosto abre a cada palavra (a voz do aparelho não entrega o áudio).
        fala.onboundary = () => pulsar();
        mudar("falando");
        sintese.speak(fala);
      }),
    [mudar],
  );

  const esperar = useCallback(() => {
    if (estadoRef.current !== "desligado") mudar("esperando");
  }, [mudar]);
  const voltarAOuvir = useCallback(() => {
    if (estadoRef.current === "esperando") mudar("ouvindo");
  }, [mudar]);

  useEffect(() => desligar, [desligar]);

  return {
    suportado,
    estado,
    ligada: estado !== "desligado",
    parcial,
    erro,
    setErro,
    ligar,
    desligar,
    falar,
    pararDeFalar,
    esperar,
    voltarAOuvir,
  };
}

export const avisoJaAceito = () => {
  try {
    return localStorage.getItem(CHAVE_DO_AVISO) === "1";
  } catch {
    return false;
  }
};
export const aceitarAviso = () => {
  try {
    localStorage.setItem(CHAVE_DO_AVISO, "1");
  } catch {
    // Sem armazenamento: o aviso volta na próxima vez.
  }
};

/** O aviso da primeira vez: o reconhecimento é do navegador. */
export function AvisoDaConversaFalada({ aoComecar, aoFechar }: { aoComecar(): void; aoFechar(): void }) {
  return (
    <div
      role="dialog"
      aria-label="Conversa falada"
      className="grid gap-2 rounded-lg border border-linha bg-suave p-3"
    >
      <p className="text-sm font-medium">Conversa falada</p>
      <p className="text-sm text-texto-2">{AVISO_DO_RECONHECIMENTO}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={aoComecar}>
          <Mic /> Começar a falar
        </Button>
        <Button type="button" variant="contorno" onClick={aoFechar}>
          Agora não
        </Button>
      </div>
    </div>
  );
}

const TEXTO_DO_ESTADO: Record<Exclude<EstadoDaFala, "desligado">, string> = {
  ouvindo: "Ouvindo... pode falar.",
  falando: "Falando. Fale ou toque aqui para interromper.",
  esperando: "Esperando a resposta...",
};

/** A faixa da conversa falada: o que o aparelho está fazendo, o que ouviu até agora e os botões. */
export function PainelDaConversaFalada({
  estado,
  parcial,
  aoParar,
  aoEncerrar,
  titulo,
  troca,
}: {
  estado: Exclude<EstadoDaFala, "desligado">;
  parcial: string;
  aoParar(): void;
  aoEncerrar(): void;
  /** M12-16: o texto da faixa na voz em tempo real. */
  titulo?: string;
  /** M12-16: o botão rápido para trocar entre a voz do aparelho e a voz em tempo real. */
  troca?: { rotulo: string; aoTrocar(): void };
}) {
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-tinta/40 bg-suave p-2"
      aria-live="polite"
    >
      <button
        type="button"
        onClick={aoParar}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
        aria-label={estado === "falando" ? "Parar de falar" : (titulo ?? TEXTO_DO_ESTADO[estado])}
      >
        <Mic
          className={estado === "ouvindo" ? "size-4 shrink-0 animate-pulse text-tinta" : "size-4 shrink-0"}
        />
        <span className="min-w-0">
          <span className="block">{titulo ?? TEXTO_DO_ESTADO[estado]}</span>
          {parcial && <span className="block truncate italic text-texto-2">{parcial}</span>}
        </span>
      </button>
      {troca && (
        <Button type="button" variant="fantasma" onClick={troca.aoTrocar}>
          {troca.rotulo}
        </Button>
      )}
      <Button type="button" variant="contorno" onClick={aoEncerrar}>
        Encerrar
      </Button>
    </div>
  );
}

/** O cartão da ação guardada: o "sim" falado ou o botão rodam exatamente o que foi guardado. */
export function CartaoDeConfirmacao({
  confirmacao,
  decidindo,
  aoDecidir,
}: {
  confirmacao: ConfirmacaoDeVoz;
  decidindo: boolean;
  aoDecidir(decisao: "confirmar" | "cancelar"): void;
}) {
  return (
    <section
      aria-label="Ação esperando a sua confirmação"
      className="grid max-w-[85%] gap-2 justify-self-start rounded-lg border border-alerta/50 bg-cartao p-3"
    >
      <p className="text-xs font-medium text-texto-2">Esperando a sua confirmação</p>
      <p className="text-sm">{confirmacao.resumo}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={decidindo} onClick={() => aoDecidir("confirmar")}>
          <Check /> Confirmar
        </Button>
        <Button type="button" variant="contorno" disabled={decidindo} onClick={() => aoDecidir("cancelar")}>
          <X /> Cancelar
        </Button>
      </div>
    </section>
  );
}
