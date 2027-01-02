/**
 * Caixa única das conversas (M8-04, decisão 0054): a lista com filtros, busca e visões salvas; a conversa aberta com o
 * histórico, a ficha resumida do contato e as tarefas dele; responder (texto, foto, documento, emojis e respostas
 * prontas com "/"), reagir com emoji, nota interna com @, assumir, passar, devolver ao agente, resolver, reabrir e criar tarefa; tempo
 * real com "fulano está respondendo". No computador, a lista, a conversa e a ficha do contato em três colunas na
 * largura e na altura da janela, cada uma rolando sozinha (decisão 0066); no celular, uma de cada vez.
 */

import {
  type Canal,
  type ConversaComContato,
  EMOJIS_PARA_REAGIR,
  type FiltroDeConversas,
  type MensagemDaConversa,
  type PessoaNaConversa,
  type RespostaPronta,
  type ResumoDaConversa,
  type SituacaoDeConversa,
  type SugestaoDeResposta,
  type Tarefa,
  type VisaoDeConversas,
} from "@mago-os/contratos";
import {
  ArrowDown,
  ArrowLeft,
  BellRing,
  CircleCheck,
  Globe,
  Hand,
  Languages,
  LifeBuoy,
  ListPlus,
  MessageCircle,
  MessagesSquare,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  Smile,
  SmilePlus,
  Sparkles,
  Square,
  StickyNote,
  X,
  Zap,
} from "lucide-react";
import type * as React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listarAgentes } from "@/agentes";
import { AvaliarResposta } from "@/componentes/AvaliarResposta";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";
import { type Acontecimento, type Lado, MOTIVOS_DA_PASSAGEM, montarLinha } from "@/linha-da-conversa";
import { corDaPessoa, dasPessoasDaConversa, nomeNaConversa, primeiroNome } from "@/pessoas-na-conversa";
import { pedir } from "@/tarefas";
import { useTempoReal } from "@/tempo-real";
import { Aviso } from "./Acesso";
import { useCaixasDeEmail, VisaoDeEmails } from "./Emails";
import { usePessoas } from "./Tarefas";
import { NegociosDoContato } from "./Vendas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const VELOCIDADES = [0.5, 1, 1.5, 2] as const;

/** O áudio da mensagem com a escolha da velocidade (0,5x, 1x, 1,5x e 2x). */
function AudioComVelocidade({ link }: { link: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [velocidade, setVelocidade] = useState<number>(1);
  // O navegador volta para 1x ao carregar o arquivo de novo: a escolha é aplicada de novo.
  const aplicar = useCallback(() => {
    if (audio.current) audio.current.playbackRate = velocidade;
  }, [velocidade]);
  useEffect(aplicar, [aplicar]);
  return (
    <span className="grid gap-1">
      {/* biome-ignore lint/a11y/useMediaCaption: o áudio do WhatsApp não tem legenda; a transcrição vem logo abaixo. */}
      <audio
        ref={audio}
        controls
        src={link}
        className="max-w-full"
        aria-label="Áudio da mensagem"
        onLoadedMetadata={aplicar}
      />
      <fieldset
        className="flex w-fit overflow-hidden rounded-md border border-linha text-xs"
        aria-label="Velocidade"
      >
        {VELOCIDADES.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={velocidade === v}
            onClick={() => setVelocidade(v)}
            className={cn(
              "px-2 py-0.5",
              velocidade === v ? "bg-tinta text-sobre-tinta" : "bg-cartao hover:bg-suave",
            )}
          >
            {`${String(v).replace(".", ",")}x`}
          </button>
        ))}
      </fieldset>
    </span>
  );
}

const NOMES_DAS_SITUACOES: Record<SituacaoDeConversa, string> = {
  aberta: "Aberta",
  esperando_cliente: "Esperando o cliente",
  esperando_equipe: "Esperando a equipe",
  resolvida: "Resolvida",
};

const ENTREGAS: Record<NonNullable<MensagemDaConversa["entrega"]>, string> = {
  pendente: "Enviando...",
  enviada: "Enviada",
  entregue: "Entregue",
  lida: "Lida",
  falhou: "Não enviada",
};

const SEM_TEXTO: Record<MensagemDaConversa["tipo"], string> = {
  texto: "",
  foto: "Foto",
  documento: "Documento",
  audio: "Áudio",
  localizacao: "Localização",
  contato: "Contato compartilhado",
  outro: "Tipo de mensagem ainda não mostrado aqui",
  nota: "Nota interna",
};

const ARQUIVO: Record<string, string> = {
  bloqueado: "Arquivo bloqueado pelo antivírus",
  grande_demais: "Arquivo maior que 25 MB, não guardado",
  nao_baixado: "Arquivo não recebido",
  apagado: "Arquivo apagado pelo prazo de 180 dias",
};

/** Os emojis mais usados, para quem está no computador (no celular, o teclado já tem). */
const EMOJIS = ["😀", "😊", "👍", "🙏", "👏", "🎉", "❤️", "✅", "⏰", "📎"];

/** Os filtros rápidos da caixa. */
const ABAS: { id: string; nome: string; filtro: (eu: string) => FiltroDeConversas }[] = [
  { id: "esperando", nome: "Esperando a equipe", filtro: () => ({ situacoes: ["esperando_equipe"] }) },
  {
    id: "minhas",
    nome: "Minhas",
    filtro: (eu) => ({ donoId: eu, situacoes: ["aberta", "esperando_cliente", "esperando_equipe"] }),
  },
  {
    id: "sem-dono",
    nome: "Sem dono",
    filtro: () => ({
      donoId: "sem",
      comAgente: false,
      situacoes: ["aberta", "esperando_cliente", "esperando_equipe"],
    }),
  },
  {
    id: "agente",
    nome: "Com o agente",
    filtro: () => ({ comAgente: true, situacoes: ["aberta", "esperando_cliente", "esperando_equipe"] }),
  },
  { id: "resolvidas", nome: "Resolvidas", filtro: () => ({ situacoes: ["resolvida"] }) },
  { id: "todas", nome: "Todas", filtro: () => ({}) },
];

const quando = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/** O filtro em query string para a rota da lista. */
function query(f: FiltroDeConversas): string {
  const q = new URLSearchParams();
  if (f.situacoes) q.set("situacoes", f.situacoes.join(","));
  if (f.canalId) q.set("canal", f.canalId);
  if (f.contatoId) q.set("contato", f.contatoId);
  if (f.donoId) q.set("dono", f.donoId);
  if (f.comAgente !== undefined) q.set("comAgente", f.comAgente ? "1" : "0");
  if (f.texto) q.set("texto", f.texto);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** O arquivo escolhido em base64, sem o prefixo data:. */
/** A situação da transcrição do áudio (M8-08), como a equipe lê embaixo do áudio. */
const TRANSCRICAO: Record<NonNullable<MensagemDaConversa["transcricao"]>["situacao"], string> = {
  transcrevendo: "Transcrevendo...",
  pronta: "",
  sem_conta: "Sem transcrição: a empresa ainda não escolheu quem transcreve (Contas de IA).",
  longa_demais: "Sem transcrição: o áudio é longo demais (até 10 minutos).",
  no_teto: "Sem transcrição: o gasto com IA chegou ao teto do mês.",
  falhou: "A transcrição falhou.",
};

/** O mais longo que a caixa grava (M8-08): 5 minutos. */
const SEGUNDOS_DA_VOZ = 300;

/**
 * Gravar a mensagem de voz (M8-08): o microfone do navegador (o Mago OS libera só para si mesmo), até 5 minutos; a
 * pessoa ouve antes de mandar ou descarta. Sai como mensagem de voz do WhatsApp (a Evolution converte o formato).
 */
function GravarVoz({ aoMandar, desligado }: { aoMandar: (voz: Blob) => Promise<void>; desligado: boolean }) {
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [pronto, setPronto] = useState<{ blob: Blob; url: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const gravador = useRef<MediaRecorder | null>(null);
  const relogio = useRef<number | null>(null);

  const parar = useCallback(() => {
    gravador.current?.stop();
    if (relogio.current) window.clearInterval(relogio.current);
    setGravando(false);
  }, []);
  useEffect(() => () => parar(), [parar]);

  async function comecar() {
    setErro(null);
    try {
      const fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(fluxo);
      const pedacos: Blob[] = [];
      r.ondataavailable = (e) => pedacos.push(e.data);
      r.onstop = () => {
        for (const t of fluxo.getTracks()) t.stop();
        const blob = new Blob(pedacos, { type: (r.mimeType || "audio/webm").split(";")[0] ?? "audio/webm" });
        setPronto({ blob, url: URL.createObjectURL(blob) });
      };
      gravador.current = r;
      r.start();
      setSegundos(0);
      setGravando(true);
      relogio.current = window.setInterval(() => {
        setSegundos((s) => {
          if (s + 1 >= SEGUNDOS_DA_VOZ) parar();
          return s + 1;
        });
      }, 1000);
    } catch {
      setErro("O navegador não deixou usar o microfone.");
    }
  }

  const tempo = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;
  if (pronto)
    return (
      <span className="flex flex-wrap items-center gap-2">
        {/* biome-ignore lint/a11y/useMediaCaption: é a voz que a própria pessoa acabou de gravar. */}
        <audio controls src={pronto.url} aria-label="Ouvir a gravação" className="h-9 max-w-56" />
        <Button
          type="button"
          size="pequeno"
          disabled={desligado}
          onClick={() => void aoMandar(pronto.blob).then(() => setPronto(null))}
        >
          Mandar a voz
        </Button>
        <Button type="button" size="pequeno" variant="fantasma" onClick={() => setPronto(null)}>
          Descartar
        </Button>
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-sm text-texto-2">
      {gravando ? (
        <Button type="button" variant="fantasma" size="icone" aria-label="Parar a gravação" onClick={parar}>
          <Square className="text-perigo" />
        </Button>
      ) : (
        <Button
          type="button"
          variant="fantasma"
          size="icone"
          aria-label="Gravar mensagem de voz"
          disabled={desligado || typeof MediaRecorder === "undefined"}
          onClick={() => void comecar()}
        >
          <Mic />
        </Button>
      )}
      {gravando && <span aria-live="polite">Gravando {tempo}</span>}
      {erro && <span className="text-perigo">{erro}</span>}
    </span>
  );
}

function emBase64(arquivo: File | Blob): Promise<string> {
  return new Promise((ok, erro) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => erro(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

const IconeDoCanal = ({ provedor }: { provedor: ConversaComContato["canal"]["provedor"] }) =>
  provedor === "site" ? (
    <Globe className="size-4 shrink-0 text-texto-2" aria-label="Chat no site" />
  ) : (
    <MessageCircle className="size-4 shrink-0 text-texto-2" aria-label="WhatsApp" />
  );

/**
 * A cor de cada situação (decisão 0066): laranja quando a equipe precisa responder, cinza quando o cliente é que
 * responde, verde resolvida e neutra aberta. O âmbar fica só para os agentes. A etiqueta é redonda, para não parecer
 * botão.
 */
const COR_DA_SITUACAO: Record<SituacaoDeConversa, string> = {
  esperando_equipe: "border-alerta/40 bg-alerta/10 text-alerta-texto",
  esperando_cliente: "border-linha bg-suave text-texto-2",
  resolvida: "border-ok/40 bg-ok/10 text-ok-texto",
  aberta: "border-linha bg-cartao text-tinta",
};
const PONTO_DA_SITUACAO: Record<SituacaoDeConversa, string> = {
  esperando_equipe: "bg-alerta",
  esperando_cliente: "bg-texto-3",
  resolvida: "bg-ok",
  aberta: "bg-tinta",
};

/**
 * O cliente escreveu na folga de 1 hora depois de resolver: a conversa segue resolvida, mas a equipe precisa ver
 * (regra 13). Vale quando a última mensagem é do contato e veio depois da resolução.
 */
export function mensagemDepoisDeResolver(c: {
  situacao: SituacaoDeConversa;
  ultimoAResponder: "contato" | "agente" | "pessoa" | null;
  ultimaMensagemEm: string | null;
  resolvidaEm: string | null;
}): boolean {
  return (
    c.situacao === "resolvida" &&
    c.ultimoAResponder === "contato" &&
    c.ultimaMensagemEm !== null &&
    c.resolvidaEm !== null &&
    new Date(c.ultimaMensagemEm).getTime() > new Date(c.resolvidaEm).getTime()
  );
}

function MensagemDepoisDeResolver({ pequena }: { pequena?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-alerta/40 bg-alerta/10 font-medium whitespace-nowrap text-alerta-texto",
        pequena ? "px-2 py-px text-[11px]" : "px-2.5 py-0.5 text-xs",
      )}
    >
      Mensagem depois de resolver
    </span>
  );
}

function EtiquetaDaSituacao({ situacao, pequena }: { situacao: SituacaoDeConversa; pequena?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border font-medium whitespace-nowrap",
        pequena ? "px-2 py-px text-[11px]" : "px-2.5 py-0.5 text-xs",
        COR_DA_SITUACAO[situacao],
      )}
      data-situacao={situacao}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", PONTO_DA_SITUACAO[situacao])} />
      {NOMES_DAS_SITUACOES[situacao]}
    </span>
  );
}

/**
 * Com quem a conversa está, como a equipe lê: o agente (pelo nome; o especialista com a marca, M9-07), o primeiro nome
 * da pessoa ("Sandro (você)") ou ninguém.
 */
function comQuem(c: ConversaComContato, euId: string, nomes: Record<string, string>): string {
  if (c.comAgente)
    return c.agenteAtual
      ? `${c.agenteAtual.nome}${c.agenteAtual.especialista ? " (especialista)" : ""}`
      : "Agente";
  if (!c.donoId) return "Sem dono";
  return nomeNaConversa(c.donoId, euId, nomes);
}

/**
 * A situação, com quem está e o canal, cada um com o seu rótulo (decisão 0066): antes era uma linha de palavras
 * soltas, e o canal (que pode se chamar "Equipe") se confundia com a situação ("Esperando a equipe").
 */
function EtiquetasDaConversa({
  c,
  euId,
  nomes,
}: {
  c: ConversaComContato;
  euId: string;
  nomes: Record<string, string>;
}) {
  const com = comQuem(c, euId, nomes);
  return (
    <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" aria-label="Situação da conversa">
      <div className="flex items-center gap-1.5">
        <dt className="text-xs text-texto-2">Situação</dt>
        <dd className="flex flex-wrap items-center gap-1.5">
          <EtiquetaDaSituacao situacao={c.situacao} />
          {mensagemDepoisDeResolver(c) && <MensagemDepoisDeResolver />}
        </dd>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <dt className="text-xs text-texto-2">Com quem</dt>
        <dd className={cn("inline-flex items-center gap-1 font-medium", c.comAgente && "text-agente-texto")}>
          {c.comAgente && <Sparkles className="size-3.5 text-agente" aria-hidden="true" />}
          {com}
        </dd>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <dt className="text-xs text-texto-2">Canal</dt>
        <dd className="inline-flex min-w-0 items-center gap-1 font-medium">
          <IconeDoCanal provedor={c.canal.provedor} />
          <span className="truncate">{c.canal.nome}</span>
        </dd>
      </div>
      {c.idiomaDoCliente && c.idiomaDoCliente !== "pt" && (
        <div className="flex items-center gap-1.5">
          <dt className="text-xs text-texto-2">Língua</dt>
          <dd className="inline-flex items-center gap-1 font-medium">
            <Languages className="size-3.5 text-texto-2" aria-hidden="true" />
            {nomeDaLingua(c.idiomaDoCliente)}
          </dd>
        </div>
      )}
      {!c.contatoIdentificado && (
        <div>
          <dt className="sr-only">Contato</dt>
          <dd className="text-xs text-texto-2">Contato não identificado</dd>
        </div>
      )}
    </dl>
  );
}

/** O nome da língua em português (decisão 0143), como "Inglês"; o próprio código se o navegador não souber. */
export function nomeDaLingua(codigo: string): string {
  try {
    const nome = new Intl.DisplayNames(["pt-BR"], { type: "language" }).of(codigo);
    return nome ? nome.charAt(0).toUpperCase() + nome.slice(1) : codigo;
  } catch {
    return codigo;
  }
}

/** As iniciais do nome, para o círculo da lista e da ficha. */
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

/** O começo da última mensagem, com quem escreveu quando não foi o contato. */
const QUEM_NA_LISTA: Record<NonNullable<ResumoDaConversa["ultimaMensagem"]>["autor"], string> = {
  contato: "",
  agente: "Agente: ",
  pessoa: "Equipe: ",
  sistema: "Automática: ",
};

/** Os filtros e as visões salvas: botões com borda pouco arredondada, que quebram a linha em vez de cortar. */
const classeDoFiltro = (ativo: boolean) =>
  cn(
    "shrink-0 rounded-md border px-2.5 py-1 text-[13px] font-medium",
    ativo
      ? "border-tinta bg-tinta text-sobre-tinta"
      : "border-linha text-texto-2 hover:bg-suave hover:text-tinta",
  );

// A lista ------------------------------------------------------------------------------------------------------------

function Lista({
  euId,
  aberta,
  aoAbrir,
  versao,
  rodape,
}: {
  euId: string;
  aberta: string | null;
  aoAbrir: (id: string) => void;
  versao: number;
  rodape: React.ReactNode;
}) {
  const [aba, setAba] = useState("esperando");
  const [canalId, setCanalId] = useState("");
  const [texto, setTexto] = useState("");
  const [busca, setBusca] = useState("");
  const [canais, setCanais] = useState<Canal[]>([]);
  const [visoes, setVisoes] = useState<VisaoDeConversas[]>([]);
  const [visao, setVisao] = useState<VisaoDeConversas | null>(null);
  const [conversas, setConversas] = useState<ResumoDaConversa[] | null>(null);
  // O nome de quem está com cada conversa vem com a lista, para todos que a veem (decisão 0066).
  const [nomes, setNomes] = useState<Record<string, string>>({});

  const filtro = useMemo<FiltroDeConversas>(() => {
    if (visao) return visao.filtro;
    const base = ABAS.find((a) => a.id === aba)?.filtro(euId) ?? {};
    return { ...base, ...(canalId ? { canalId } : {}), ...(busca.length >= 2 ? { texto: busca } : {}) };
  }, [aba, canalId, busca, euId, visao]);

  const carregar = useCallback(async () => {
    const r = await pedir<{ conversas: ResumoDaConversa[]; pessoas?: PessoaNaConversa[] }>(
      "GET",
      `/conversas-com-contatos${query(filtro)}`,
    );
    setConversas(r.ok ? (r.dados?.conversas ?? []) : []);
    setNomes(dasPessoasDaConversa(r.ok ? r.dados?.pessoas : []).nomes);
  }, [filtro]);
  useEffect(() => {
    void carregar();
  }, [carregar, versao]);
  useEffect(() => {
    void pedir<{ canais: Canal[] }>("GET", "/canais").then((r) =>
      setCanais(r.ok ? (r.dados?.canais ?? []) : []),
    );
    void pedir<{ visoes: VisaoDeConversas[] }>("GET", "/conversas-visoes").then((r) =>
      setVisoes(r.dados?.visoes ?? []),
    );
  }, []);

  async function salvarVisao() {
    const nome = prompt("Nome da visão (ex.: Comercial sem dono)");
    if (!nome?.trim()) return;
    const r = await pedir<VisaoDeConversas>("POST", "/conversas-visoes", { nome: nome.trim(), filtro });
    if (r.ok && r.dados)
      setVisoes((v) => [...v.filter((x) => x.id !== r.dados?.id), r.dados as VisaoDeConversas]);
  }
  async function apagarVisao(v: VisaoDeConversas) {
    if (!confirm(`Apagar a visão "${v.nome}"?`)) return;
    await pedir("DELETE", `/conversas-visoes/${v.id}`);
    setVisoes((l) => l.filter((x) => x.id !== v.id));
    if (visao?.id === v.id) setVisao(null);
  }

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Lista de conversas">
      <div className="grid shrink-0 gap-3 border-b border-linha p-3 md:p-4">
        <div className="flex items-baseline gap-2">
          <h1 className="text-xl font-bold tracking-tight">Conversas</h1>
          {conversas && conversas.length > 0 && (
            <span className="text-sm text-texto-2" title="Conversas neste filtro">
              {conversas.length}
            </span>
          )}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setVisao(null);
            setBusca(texto.trim());
          }}
        >
          <label className="sr-only" htmlFor="busca-conversas">
            Buscar conversas
          </label>
          <input
            id="busca-conversas"
            className="h-10 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-sm"
            placeholder="Nome, telefone ou texto"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <Button type="submit" variant="contorno" size="icone" aria-label="Buscar">
            <Search />
          </Button>
        </form>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtros">
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={!visao && aba === a.id}
              onClick={() => {
                setVisao(null);
                setAba(a.id);
              }}
              className={classeDoFiltro(!visao && aba === a.id)}
            >
              {a.nome}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {canais.length > 0 && (
            <select
              aria-label="Canal"
              className="h-8 min-w-0 max-w-full rounded-md border border-linha bg-cartao px-2 text-[13px]"
              value={canalId}
              onChange={(e) => {
                setVisao(null);
                setCanalId(e.target.value);
              }}
            >
              <option value="">Todos os canais</option>
              {canais.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          )}
          {visoes.map((v) => (
            <span key={v.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => setVisao(v)}
                className={classeDoFiltro(visao?.id === v.id)}
              >
                {v.nome}
              </button>
              <button
                type="button"
                className="grid size-7 place-items-center rounded-md text-texto-2 hover:bg-suave hover:text-tinta"
                aria-label={`Apagar a visão ${v.nome}`}
                onClick={() => void apagarVisao(v)}
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          <Button size="pequeno" variant="fantasma" className="h-8 px-2" onClick={() => void salvarVisao()}>
            <Plus /> Salvar visão
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {conversas === null && <p className="p-4 text-sm text-texto-2">Carregando...</p>}
        {conversas?.length === 0 && <p className="p-4 text-sm text-texto-2">Nenhuma conversa aqui.</p>}
        <ul className="divide-y divide-linha">
          {conversas?.map(({ conversa: c, ultimaMensagem: u }) => {
            const esta = aberta === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => aoAbrir(c.id)}
                  aria-current={esta ? "true" : undefined}
                  className={cn(
                    "relative flex w-full items-start gap-3 px-3 py-3 text-left text-sm hover:bg-suave md:px-4",
                    esta &&
                      "bg-suave before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-tinta",
                    c.canal.situacao === "desconectado" && "bg-perigo/5",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-full bg-linha text-xs font-semibold"
                  >
                    {iniciais(c.contatoNome)}
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{c.contatoNome}</span>
                      <span className="shrink-0 text-xs text-texto-2">
                        {quando(c.ultimaMensagemEm ?? c.abertaEm)}
                      </span>
                    </span>
                    <span className="truncate text-texto-2">
                      {u ? `${QUEM_NA_LISTA[u.autor]}${u.trecho ?? SEM_TEXTO[u.tipo]}` : "Sem mensagens"}
                    </span>
                    {/* Compacto: a situação na etiqueta colorida, com quem está e o canal com o ícone, para não se confundirem. */}
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-texto-2">
                      <EtiquetaDaSituacao situacao={c.situacao} pequena />
                      {mensagemDepoisDeResolver(c) && <MensagemDepoisDeResolver pequena />}
                      <span
                        className={cn("inline-flex items-center gap-1", c.comAgente && "text-agente-texto")}
                      >
                        {c.comAgente && <Sparkles className="size-3 text-agente" aria-hidden="true" />}
                        <span className="sr-only">Com quem: </span>
                        {comQuem(c, euId, nomes)}
                      </span>
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <IconeDoCanal provedor={c.canal.provedor} />
                        <span className="sr-only">Canal: </span>
                        <span className="truncate">{c.canal.nome}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {rodape}
    </section>
  );
}

// A conversa aberta ---------------------------------------------------------------------------------------------------

interface ConversaCompleta {
  conversa: ConversaComContato;
  mensagens: MensagemDaConversa[];
  anterior: ConversaComContato | null;
  pode: { responder: boolean; editar: boolean };
  canalTemAgente: boolean;
  /** As sugestões do agente esperando uma pessoa (M8-05, modo "sugere"). */
  sugestoes: SugestaoDeResposta[];
  /** O botão "Sugerir resposta" (decisão 0150): se aparece, e como está o último pedido. */
  sugestaoPedida?: { pode: boolean; escrevendo: boolean; semSugestao: { motivo: string | null } | null };
  /** Quem escreveu, está com a conversa ou a resolveu: o primeiro nome e a posição da cor (decisão 0066). */
  pessoas?: PessoaNaConversa[];
}

/**
 * Um trecho entre colchetes que o agente deixou para a equipe completar ("[confirmar a carga horária]"). Enviar a
 * sugestão assim mandaria ao cliente uma anotação interna; por isso a tela pergunta antes.
 */
function temTrechoParaCompletar(texto: string): boolean {
  return /\[[^[\]\n]*\S[^[\]\n]*\]/.test(texto);
}

/** Quanto tempo a sugestão recém-chegada espera antes de aceitar o clique em "Enviar" ou "Descartar". */
const SUGESTAO_PRONTA_EM_MS = 1500;

/** A sugestão do agente: enviar como está, editar e enviar, ou descartar. */
function Sugestao({
  s,
  conversaId,
  aoMudar,
}: {
  s: SugestaoDeResposta;
  conversaId: string;
  aoMudar: (m?: Mensagem) => void;
}) {
  const [texto, setTexto] = useState(s.texto);
  const [enviando, setEnviando] = useState(false);
  // A sugestão aparece em tempo real e empurra a tela para baixo: o botão "Enviar" pode cair onde a pessoa ia clicar.
  // Nos primeiros instantes, os botões ainda não respondem (ajuste do teste do marco, 29/11/2026).
  const [pronta, setPronta] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPronta(true), SUGESTAO_PRONTA_EM_MS);
    return () => clearTimeout(t);
  }, []);
  async function enviar() {
    if (
      temTrechoParaCompletar(texto) &&
      !window.confirm("Esta resposta ainda tem um trecho para completar. Enviar mesmo assim?")
    )
      return;
    setEnviando(true);
    const mudou = texto.trim() !== s.texto;
    const r = await pedir(
      "POST",
      `/conversas-com-contatos/${conversaId}/sugestoes/${s.id}/enviar`,
      mudou ? { texto: texto.trim() } : {},
    );
    setEnviando(false);
    aoMudar(r.ok ? undefined : { tipo: "erro", texto: r.mensagem ?? "" });
  }
  async function descartar() {
    const r = await pedir("POST", `/conversas-com-contatos/${conversaId}/sugestoes/${s.id}/descartar`);
    aoMudar(r.ok ? undefined : { tipo: "erro", texto: r.mensagem ?? "" });
  }
  return (
    <section
      className="grid gap-2 rounded-lg border border-tinta/30 bg-suave p-3 text-sm"
      aria-label="Sugestão do agente"
    >
      <span className="text-xs font-medium text-texto-2">Sugestão do agente (o cliente ainda não viu)</span>
      {s.midia && (
        <a
          href={`/api/vendas/midias/${s.midia.id}/arquivo`}
          target="_blank"
          rel="noreferrer"
          className="justify-self-start rounded-md border border-linha bg-cartao px-2 py-1 text-xs underline-offset-2 hover:underline"
        >
          Mídia: {s.midia.nome}
        </a>
      )}
      <label className="sr-only" htmlFor={`sugestao-${s.id}`}>
        {s.midia ? "Legenda da mídia" : "Texto da sugestão"}
      </label>
      <textarea
        id={`sugestao-${s.id}`}
        className="w-full rounded-md border border-linha bg-cartao p-2"
        rows={3}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={4096}
      />
      {s.traducao && (
        <p className="grid gap-0.5 border-l-2 border-linha pl-2 text-sm">
          <span className="inline-flex items-center gap-1 text-xs text-texto-2">
            <Languages className="size-3" aria-hidden="true" /> Em português (só a equipe vê; o cliente recebe
            o texto acima)
          </span>
          <span className="whitespace-pre-wrap break-words">{s.traducao}</span>
        </p>
      )}
      <div className="flex gap-2">
        <Button
          size="pequeno"
          disabled={!pronta || enviando || (!texto.trim() && !s.midia)}
          onClick={() => void enviar()}
        >
          {texto.trim() === s.texto ? "Enviar" : "Enviar editada"}
        </Button>
        <Button size="pequeno" variant="fantasma" disabled={!pronta} onClick={() => void descartar()}>
          Descartar
        </Button>
      </div>
      <AvaliarResposta tipo="sugestao_de_resposta" id={s.id} />
    </section>
  );
}

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/**
 * O tom de cada lado (decisão 0066): o contato à esquerda num cinza neutro; a equipe à direita num cartão com a borda
 * na cor da pessoa (a cor entra pela Bolha; sem pessoa, como "pelo celular", a borda é neutra); o agente à direita no
 * mesmo cartão, com a borda âmbar (âmbar = agentes); a mensagem automática à direita, só com o contorno tracejado; a
 * nota interna no meio, amarela e tracejada.
 */
const TOM: Record<Lado, string> = {
  contato: "bg-suave text-tinta border border-transparent",
  equipe: "bg-cartao text-tinta border",
  agente: "bg-cartao text-tinta border border-agente/60",
  automatica: "bg-transparent text-texto-2 border border-dashed border-linha",
  nota: "border border-dashed border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100",
};

const ALINHAMENTO: Record<Lado, string> = {
  contato: "justify-items-start",
  equipe: "justify-items-end",
  agente: "justify-items-end",
  automatica: "justify-items-end",
  nota: "justify-items-center",
};

/**
 * As reações com emoji no WhatsApp (decisão 0149): as que a mensagem tem e, na do cliente, o botão de reagir. Tocar no
 * emoji já escolhido tira a reação.
 */
function Reacoes({
  m,
  nomeDe,
  contato,
  aoReagir,
}: {
  m: MensagemDaConversa;
  nomeDe: (id: string) => string;
  contato: string;
  /** Ausente: a pessoa não pode responder nesta conversa. */
  aoReagir?: ((id: string, emoji: string | null) => Promise<void>) | undefined;
}) {
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const botao = useRef<HTMLButtonElement | null>(null);
  const lista = useRef<HTMLFieldSetElement | null>(null);
  const daEquipe = m.reacoes?.equipe;
  const doContato = m.reacoes?.contato;
  const pode = !!m.podeReagir && !!aoReagir;
  // Na última mensagem, a lista abriria embaixo do campo de resposta: rola só o que falta para ela aparecer.
  useEffect(() => {
    if (!aberto) return;
    lista.current?.scrollIntoView({ block: "nearest" });
    lista.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [aberto]);
  if (!pode && !daEquipe && !doContato) return null;
  function fechar() {
    setAberto(false);
    botao.current?.focus({ preventScroll: true });
  }
  async function escolher(emoji: string) {
    if (!aoReagir) return;
    setEnviando(true);
    await aoReagir(m.id, daEquipe?.emoji === emoji ? null : emoji);
    setEnviando(false);
    fechar();
  }
  const quem = daEquipe ? (daEquipe.pessoaId ? nomeDe(daEquipe.pessoaId) : "Pelo celular") : "";
  const ficha =
    "inline-flex items-center gap-1 rounded-full border border-linha bg-cartao px-2 py-0.5 text-xs text-texto-2";
  return (
    <>
      <span className="flex flex-wrap items-center gap-1.5 empty:hidden">
        {doContato && (
          <span className={ficha} data-reacao="contato">
            <span className="text-base leading-none">{doContato.emoji}</span> {contato}
          </span>
        )}
        {daEquipe && (
          <span className={ficha} data-reacao="equipe">
            <span className="text-base leading-none">{daEquipe.emoji}</span> {quem}
          </span>
        )}
      </span>
      {pode && (
        <button
          ref={botao}
          type="button"
          className="absolute left-full top-1/2 ml-1 grid size-9 -translate-y-1/2 place-items-center rounded-full text-texto-2 hover:bg-suave hover:text-tinta aria-expanded:bg-suave aria-expanded:text-tinta max-md:size-11"
          aria-label="Reagir com emoji"
          title="Reagir com emoji"
          aria-expanded={aberto}
          onClick={() => !enviando && setAberto(!aberto)}
        >
          <SmilePlus className="size-4" aria-hidden="true" />
        </button>
      )}
      {pode && aberto && (
        <fieldset
          ref={lista}
          className="flex scroll-mb-3 flex-wrap gap-0.5 border-t border-linha pt-1.5"
          aria-label="Escolha a reação"
          disabled={enviando}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            fechar();
          }}
        >
          {EMOJIS_PARA_REAGIR.map((e) => (
            <button
              key={e}
              type="button"
              className="grid size-9 place-items-center rounded-full text-xl hover:bg-suave aria-pressed:bg-suave aria-pressed:ring-1 aria-pressed:ring-tinta disabled:opacity-50 max-md:size-11"
              aria-label={daEquipe?.emoji === e ? `Tirar a reação ${e}` : `Reagir com ${e}`}
              aria-pressed={daEquipe?.emoji === e}
              onClick={() => void escolher(e)}
            >
              {e}
            </button>
          ))}
        </fieldset>
      )}
    </>
  );
}

/** O conteúdo de uma mensagem: arquivo, transcrição, texto, as reações e a entrega. */
function Bolha({
  m,
  lado,
  borda,
  conversaId,
  aoTentar,
  aoTranscrever,
  emOutraLingua,
  reacoes,
}: {
  m: MensagemDaConversa;
  /** Decisão 0149: as reações e o botão de reagir. */
  reacoes: React.ReactNode;
  lado: Lado;
  /** Decisão 0143: o cliente escreve em outra língua; a mensagem dele ganha o "Ver em português". */
  emOutraLingua?: boolean | undefined;
  /** A borda na cor da pessoa da equipe que escreveu. */
  borda?: string;
  conversaId: string;
  aoTentar: (id: string) => void;
  aoTranscrever: (id: string) => void;
}) {
  const [link, setLink] = useState<string | null>(null);
  // A tradução que chegou com a mensagem manda (ela pode sair do áudio quando a resposta escrita vem depois); a pedida
  // no "Ver em português" fica só enquanto a mensagem não traz a dela.
  const [pedida, setTraducao] = useState<string | null>(null);
  const traducao = m.traducao ?? pedida;
  const [traduzindo, setTraduzindo] = useState(false);
  const [semTraducao, setSemTraducao] = useState<string | null>(null);
  const disponivel = m.arquivo?.situacao === "disponivel";
  async function traduzir() {
    setTraduzindo(true);
    setSemTraducao(null);
    const r = await pedir<{ traducao: string }>(
      "POST",
      `/conversas-com-contatos/${conversaId}/mensagens/${m.id}/traducao`,
    );
    setTraduzindo(false);
    if (r.dados?.traducao) setTraducao(r.dados.traducao);
    else setSemTraducao(r.mensagem ?? "Não deu para traduzir agora.");
  }
  const temTexto = !!(m.texto?.trim() || m.transcricao?.texto?.trim());
  useEffect(() => {
    if (!disponivel || !m.arquivo) return;
    void pedir<{ url: string }>("GET", `/conversas-com-contatos/${conversaId}/arquivos/${m.arquivo.id}`).then(
      (r) => setLink(r.dados?.url ?? null),
    );
  }, [disponivel, m.arquivo, conversaId]);
  return (
    <li
      className={cn(
        "relative grid w-fit max-w-[min(85%,42rem)] gap-1 rounded-lg px-3 py-2 text-sm",
        lado === "nota" && "max-w-[min(92%,46rem)]",
        TOM[lado],
        lado === "equipe" && (borda ?? "border-tinta/40"),
      )}
      title={new Date(m.enviadaEm).toLocaleString("pt-BR")}
      data-lado={lado}
    >
      {m.tipo === "foto" && link && <img src={link} alt="Foto da mensagem" className="max-h-64 rounded" />}
      {m.tipo === "audio" && disponivel && link && <AudioComVelocidade link={link} />}
      {m.arquivo && m.tipo !== "foto" && m.tipo !== "audio" && disponivel && link && (
        <a className="underline" href={link} target="_blank" rel="noreferrer">
          {m.arquivo.nome}
        </a>
      )}
      {m.transcricao && (
        <span className="grid gap-0.5 border-l-2 border-linha pl-2">
          <span className="inline-flex items-center gap-1 text-xs opacity-75">
            <Mic className="size-3" aria-hidden="true" /> Transcrição automática
          </span>
          {m.transcricao.texto && (
            <span className="whitespace-pre-wrap break-words">{m.transcricao.texto}</span>
          )}
          {m.transcricao.situacao !== "pronta" && (
            <span className="text-xs italic">
              {TRANSCRICAO[m.transcricao.situacao]}
              {m.transcricao.situacao !== "transcrevendo" && (
                <button type="button" className="ml-2 underline" onClick={() => aoTranscrever(m.id)}>
                  Transcrever de novo
                </button>
              )}
            </span>
          )}
        </span>
      )}
      {m.arquivo && !disponivel && (
        <span className="text-xs italic">{ARQUIVO[m.arquivo.situacao] ?? ""}</span>
      )}
      {/* O texto do contato é só texto: nunca vira HTML. */}
      {(m.texto || (!m.arquivo && !m.transcricao)) && (
        <span className="whitespace-pre-wrap break-words">{m.texto ?? SEM_TEXTO[m.tipo]}</span>
      )}
      {/* Decisão 0143: a tradução para o português, só para a equipe. */}
      {traducao && (
        <span className="grid gap-0.5 border-l-2 border-linha pl-2">
          <span className="inline-flex items-center gap-1 text-xs opacity-75">
            <Languages className="size-3" aria-hidden="true" /> Em português (só a equipe vê)
          </span>
          <span className="whitespace-pre-wrap break-words">{traducao}</span>
        </span>
      )}
      {!traducao && emOutraLingua && lado === "contato" && temTexto && (
        <span className="text-xs">
          <button
            type="button"
            className="underline disabled:opacity-60"
            disabled={traduzindo}
            onClick={() => void traduzir()}
          >
            {traduzindo ? "Traduzindo..." : "Ver em português"}
          </button>
          {semTraducao && <span className="ml-2 text-perigo">{semTraducao}</span>}
        </span>
      )}
      {reacoes}
      {(m.entrega || m.pelaApi) && (
        <span
          className={cn(
            "flex flex-wrap items-center justify-end gap-x-1.5 text-[11px] opacity-70",
            m.entrega === "falhou" && "font-medium opacity-100",
            m.entrega === "falhou" && "text-perigo",
          )}
        >
          {m.pelaApi && <span>pela API</span>}
          {m.entrega && (
            <span>
              {ENTREGAS[m.entrega]}
              {m.motivoDaFalha ? `: ${m.motivoDaFalha}` : ""}
            </span>
          )}
          {m.entrega === "falhou" && !m.peloCelular && (
            <button type="button" className="underline" onClick={() => aoTentar(m.id)}>
              Tentar de novo
            </button>
          )}
        </span>
      )}
      {lado === "agente" && m.autor === "agente" && (
        <AvaliarResposta tipo="mensagem_ao_contato" id={m.id} carregar={false} />
      )}
    </li>
  );
}

const ICONE_DO_ACONTECIMENTO: Record<Acontecimento, typeof Hand> = {
  passagem: Hand,
  gestor: BellRing,
  resolvida: CircleCheck,
};

/** A linha da conversa: o dia, os grupos de mensagens com quem falou e a hora, e os acontecimentos discretos. */
function Linha({
  dados,
  euId,
  nomes,
  posicoes,
  agentes,
  aoTentar,
  aoTranscrever,
  aoReagir,
}: {
  dados: ConversaCompleta;
  euId: string;
  nomes: Record<string, string>;
  /** A posição de cada pessoa na ordem de entrada na empresa, para a cor dela (vem com a conversa). */
  posicoes: Record<string, number>;
  agentes: Record<string, string>;
  aoTentar: (id: string) => void;
  aoTranscrever: (id: string) => void;
  aoReagir: (id: string, emoji: string | null) => Promise<void>;
}) {
  const c = dados.conversa;
  const nomeDe = (id: string) => nomeNaConversa(id, euId, nomes);
  const linha = montarLinha(c, dados.mensagens, nomeDe);
  function quem(lado: Lado, m: MensagemDaConversa): React.ReactNode {
    const agente = (m.autorAgenteId && agentes[m.autorAgenteId]) || "Agente";
    if (lado === "contato") return c.contatoNome;
    if (lado === "automatica")
      return (
        <>
          <Zap className="size-3" aria-hidden="true" /> Mensagem automática
        </>
      );
    if (lado === "agente")
      return (
        <>
          <Sparkles className="size-3 text-agente" aria-hidden="true" />
          <span className="text-agente-texto">{agente}</span>
          <span className="rounded-sm bg-agente/15 px-1 text-[10px] font-semibold tracking-wide text-agente-texto">
            IA
          </span>
        </>
      );
    if (lado === "nota")
      return (
        <>
          <StickyNote className="size-3" aria-hidden="true" />
          {m.autor === "agente"
            ? `Nota de ${agente}`
            : m.autor === "sistema"
              ? "Nota automática"
              : `Nota de ${m.autorPessoaId ? nomeDe(m.autorPessoaId) : "alguém da equipe"}`}
          <span>· Só a equipe vê</span>
        </>
      );
    if (m.peloCelular) return "Pelo celular";
    if (!m.autorPessoaId) return "Equipe";
    return <span className={corDaPessoa(m.autorPessoaId, posicoes).texto}>{nomeDe(m.autorPessoaId)}</span>;
  }
  return (
    <ol className="grid gap-3" aria-label="Mensagens">
      {linha.map((item) => {
        if (item.tipo === "dia")
          return (
            <li key={item.chave} className="flex items-center gap-3 py-1 text-xs font-medium text-texto-2">
              <span className="h-px flex-1 bg-linha" aria-hidden="true" />
              {item.rotulo}
              <span className="h-px flex-1 bg-linha" aria-hidden="true" />
            </li>
          );
        if (item.tipo === "acontecimento") {
          const Icone = ICONE_DO_ACONTECIMENTO[item.qual];
          return (
            <li
              key={item.chave}
              className="flex items-center justify-center gap-1.5 text-center text-xs text-texto-2"
              data-acontecimento={item.qual}
            >
              <Icone className="size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {item.texto} · {hora(item.em)}
              </span>
            </li>
          );
        }
        const primeira = item.mensagens[0] as MensagemDaConversa;
        // A cor da pessoa da equipe vai no nome e na borda do quadro (pedido do Sandro, 01/12/2026).
        const cor =
          item.lado === "equipe" && primeira.autorPessoaId && !primeira.peloCelular
            ? corDaPessoa(primeira.autorPessoaId, posicoes)
            : null;
        return (
          <li key={item.chave} className={cn("grid gap-1", ALINHAMENTO[item.lado])}>
            <span
              className={cn(
                "flex items-center gap-1 px-1 text-xs text-texto-2",
                item.lado === "contato" ? "" : "flex-row-reverse",
                item.lado === "nota" && "flex-row text-amber-800 dark:text-amber-200",
              )}
            >
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-medium",
                  // A mensagem automática fica em cinza neutro, para não se confundir com nenhuma pessoa.
                  item.lado === "automatica" ? "text-texto-2" : "text-tinta",
                )}
              >
                {quem(item.lado, primeira)}
              </span>
              <span aria-hidden="true">·</span>
              <time dateTime={item.em}>{hora(item.em)}</time>
            </span>
            <ol className={cn("grid w-full gap-1", ALINHAMENTO[item.lado])}>
              {item.mensagens.map((m) => (
                <Bolha
                  key={m.id}
                  m={m}
                  lado={item.lado}
                  {...(cor ? { borda: cor.borda } : {})}
                  conversaId={c.id}
                  aoTentar={aoTentar}
                  aoTranscrever={aoTranscrever}
                  emOutraLingua={!!c.idiomaDoCliente && c.idiomaDoCliente !== "pt"}
                  reacoes={
                    <Reacoes
                      m={m}
                      nomeDe={nomeDe}
                      contato={c.contatoNome}
                      aoReagir={dados.pode.responder ? aoReagir : undefined}
                    />
                  }
                />
              ))}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

/** A ficha do contato e da conversa (quem não vê os contatos vê só o nome), na terceira coluna. */
function Ficha({
  dados,
  com,
  aoFechar,
}: {
  dados: ConversaCompleta;
  /** Com quem a conversa está (o agente, você, o nome da pessoa ou "Sem dono"). */
  com: string;
  aoFechar: () => void;
}) {
  const c = dados.conversa;
  const [ficha, setFicha] = useState<{
    contato?: { identificadores: { tipo: string; valor: string }[]; observacoes: string | null };
    tarefas: Tarefa[];
  } | null>(null);
  useEffect(() => {
    void pedir<NonNullable<typeof ficha>>("GET", `/contatos/${c.contatoId}`).then((r) =>
      setFicha(r.ok ? (r.dados ?? null) : null),
    );
  }, [c.contatoId]);
  // No balão do site (M8-07): a página de onde o visitante veio e a última em que escreveu.
  const paginas = dados.mensagens.flatMap((m) => (m.autor === "contato" && m.pagina ? [m.pagina] : []));
  const primeira = paginas[0];
  const ultima = paginas.at(-1);
  return (
    <aside className="flex h-full min-h-0 flex-col bg-cartao" aria-label="Ficha do contato">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-linha px-4 py-2">
        {/* No celular, a ficha é uma tela própria, com "voltar" para a conversa. */}
        <Button
          variant="fantasma"
          size="pequeno"
          className="-ml-2 h-11 md:hidden"
          aria-label="Voltar à conversa"
          onClick={aoFechar}
        >
          <ArrowLeft /> Conversa
        </Button>
        <span className="text-sm font-semibold max-md:hidden">Ficha do contato</span>
        <Button
          variant="fantasma"
          size="icone"
          className="size-9 max-md:hidden"
          aria-label="Fechar a ficha"
          onClick={aoFechar}
        >
          <PanelRightClose className="hidden xl:block" />
          <X className="xl:hidden" />
        </Button>
      </div>
      <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-4 text-sm">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-linha text-sm font-semibold"
          >
            {iniciais(c.contatoNome)}
          </span>
          <div className="grid min-w-0">
            <a
              className="truncate font-semibold underline-offset-2 hover:underline"
              href={`/contatos/${c.contatoId}`}
            >
              {c.contatoNome}
            </a>
            <span className="truncate text-texto-2">{c.identificador}</span>
          </div>
        </div>
        {ficha?.contato && ficha.contato.identificadores.length > 0 && (
          <dl className="grid gap-1">
            <dt className="text-xs font-medium text-texto-2">Contatos</dt>
            {ficha.contato.identificadores.slice(0, 4).map((i) => (
              <dd key={`${i.tipo}-${i.valor}`} className="break-all">
                {i.valor}
              </dd>
            ))}
          </dl>
        )}
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
          <dt className="text-texto-2">Situação</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            <EtiquetaDaSituacao situacao={c.situacao} />
            {mensagemDepoisDeResolver(c) && <MensagemDepoisDeResolver />}
          </dd>
          <dt className="text-texto-2">Com quem</dt>
          <dd className={cn("min-w-0 truncate", c.comAgente && "text-agente-texto")}>{com}</dd>
          <dt className="text-texto-2">Canal</dt>
          <dd className="min-w-0 truncate">{c.canal.nome}</dd>
          <dt className="text-texto-2">Aberta em</dt>
          <dd>{quando(c.abertaEm)}</dd>
          {c.resolvidaEm && (
            <>
              <dt className="text-texto-2">Resolvida em</dt>
              <dd>{quando(c.resolvidaEm)}</dd>
            </>
          )}
        </dl>
        <NegociosDoContato contato={{ id: c.contatoId, nome: c.contatoNome }} />
        {c.canal.provedor === "site" && primeira && (
          <div className="grid gap-1">
            <span className="text-xs font-medium text-texto-2">No site</span>
            <span>
              Veio de{" "}
              <a className="underline" href={primeira.url} target="_blank" rel="noopener noreferrer">
                {primeira.titulo || primeira.url}
              </a>
            </span>
            {ultima && ultima.url !== primeira.url && (
              <span>
                Agora em{" "}
                <a className="underline" href={ultima.url} target="_blank" rel="noopener noreferrer">
                  {ultima.titulo || ultima.url}
                </a>
              </span>
            )}
          </div>
        )}
        {ficha?.contato?.observacoes && (
          <div className="grid gap-1">
            <span className="text-xs font-medium text-texto-2">Observações</span>
            <p className="whitespace-pre-wrap">{ficha.contato.observacoes.slice(0, 400)}</p>
          </div>
        )}
        {ficha && ficha.tarefas.length > 0 && (
          <div className="grid gap-1">
            <span className="text-xs font-medium text-texto-2">Tarefas</span>
            {ficha.tarefas.slice(0, 5).map((t) => (
              <a key={t.id} href={`/tarefas/${t.id}`} className="truncate underline-offset-2 hover:underline">
                {t.titulo}
              </a>
            ))}
          </div>
        )}
        {dados.anterior && (
          <a className="text-texto-2 underline" href={`/conversas/${dados.anterior.id}`}>
            Conversa anterior ({quando(dados.anterior.abertaEm)}, resolvida)
          </a>
        )}
      </div>
    </aside>
  );
}

function Escrever({
  dados,
  respostas,
  pessoas,
  aoMandar,
  aoPedirSugestao,
}: {
  dados: ConversaCompleta;
  respostas: RespostaPronta[];
  pessoas: { id: string; nome: string }[];
  aoMandar: (m?: Mensagem) => void;
  /** Pede uma sugestão ao agente (decisão 0150). */
  aoPedirSugestao: () => Promise<void>;
}) {
  const id = dados.conversa.id;
  const [pedindo, setPedindo] = useState(false);
  const escrevendo = pedindo || !!dados.sugestaoPedida?.escrevendo;
  const [modo, setModo] = useState<"responder" | "nota">("responder");
  const [texto, setTexto] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [mencoes, setMencoes] = useState<string[]>([]);
  const [emojis, setEmojis] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const ultimoAvisoDeDigitando = useRef(0);
  const sugestoes =
    modo === "responder" && texto.startsWith("/")
      ? respostas.filter((r) => r.nome.startsWith(texto.slice(1).toLowerCase())).slice(0, 6)
      : [];

  function digitar(v: string) {
    setTexto(v);
    const agora = Date.now();
    if (modo === "responder" && agora - ultimoAvisoDeDigitando.current > 5000) {
      ultimoAvisoDeDigitando.current = agora;
      void pedir("POST", `/conversas-com-contatos/${id}/digitando`);
    }
  }

  async function mandar() {
    if (!texto.trim() && !arquivo) return;
    setEnviando(true);
    let r: { ok: boolean; mensagem?: string };
    if (modo === "nota") {
      r = await pedir("POST", `/conversas-com-contatos/${id}/notas`, { texto: texto.trim(), mencoes });
    } else {
      if (arquivo && arquivo.size > 25 * 1024 * 1024) {
        setEnviando(false);
        return aoMandar({ tipo: "erro", texto: "O arquivo precisa ter até 25 MB." });
      }
      const corpo = {
        ...(texto.trim() ? { texto: texto.trim() } : {}),
        ...(arquivo
          ? {
              arquivo: {
                nome: arquivo.name,
                tipo: arquivo.type || "application/octet-stream",
                base64: await emBase64(arquivo),
              },
            }
          : {}),
      };
      r = await pedir("POST", `/conversas-com-contatos/${id}/mensagens`, corpo);
    }
    setEnviando(false);
    if (!r.ok) return aoMandar({ tipo: "erro", texto: r.mensagem ?? "" });
    setTexto("");
    setArquivo(null);
    setMencoes([]);
    aoMandar();
  }

  if (dados.conversa.situacao === "resolvida")
    return (
      <p className="shrink-0 border-t border-linha px-4 py-3 text-sm text-texto-2">
        Conversa resolvida. Reabra para responder.
      </p>
    );
  const aba = (ativo: boolean) =>
    cn(
      "inline-flex h-8 items-center gap-1 rounded-[5px] px-2.5 text-[13px] font-medium",
      ativo ? "bg-cartao text-tinta shadow-sm" : "text-texto-2 hover:text-tinta",
    );
  return (
    <div
      className={cn(
        "grid shrink-0 gap-2 border-t border-linha p-3 md:px-4",
        modo === "nota" && "bg-amber-50/60 dark:bg-amber-950/20",
      )}
    >
      {sugestoes.length > 0 && (
        <ul
          className="grid gap-1 rounded-md border border-linha bg-cartao p-1"
          aria-label="Respostas prontas"
        >
          {sugestoes.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="w-full rounded-sm px-2 py-1 text-left text-sm hover:bg-suave"
                onClick={() => setTexto(s.texto)}
              >
                <span className="font-medium">/{s.nome}</span>{" "}
                <span className="text-texto-2">{s.texto.slice(0, 60)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="sr-only" htmlFor={`texto-${id}`}>
        {modo === "nota" ? "Nota interna (só a equipe vê)" : "Mensagem para o contato"}
      </label>
      <textarea
        id={`texto-${id}`}
        rows={1}
        className={cn(
          "field-sizing-content max-h-40 min-h-11 w-full resize-none md:min-h-16 rounded-md border bg-cartao px-3 py-2 text-sm",
          modo === "nota" ? "border-dashed border-amber-400" : "border-linha",
        )}
        placeholder={
          modo === "nota" ? "Só a equipe vê esta nota" : 'Escreva a resposta ("/" para as respostas prontas)'
        }
        value={texto}
        onChange={(e) => digitar(e.target.value)}
        onKeyDown={(e) => {
          // Ctrl+Enter (ou Cmd+Enter no Mac) envia; Enter sozinho pula a linha.
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void mandar();
          }
        }}
        maxLength={4096}
      />
      {modo === "nota" && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Chamar alguém na nota"
            className="h-8 rounded-md border border-linha bg-cartao px-2 text-sm"
            value=""
            onChange={(e) => e.target.value && setMencoes((m) => [...new Set([...m, e.target.value])])}
          >
            <option value="">@ Chamar alguém</option>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
          {mencoes.map((m) => (
            <button
              key={m}
              type="button"
              className="inline-flex items-center gap-1 rounded-md bg-suave px-2 py-0.5 text-xs"
              onClick={() => setMencoes((l) => l.filter((x) => x !== m))}
            >
              @{pessoas.find((p) => p.id === m)?.nome ?? "pessoa"} <X className="size-3" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {modo === "responder" && emojis && (
        <div className="flex flex-wrap gap-1">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className="rounded-md px-1 text-lg hover:bg-suave"
              onClick={() => setTexto((t) => `${t}${e}`)}
            >
              {e}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex rounded-md bg-suave p-0.5" role="tablist" aria-label="Responder ou nota">
          <button
            type="button"
            role="tab"
            aria-selected={modo === "responder"}
            className={aba(modo === "responder")}
            onClick={() => setModo("responder")}
          >
            Responder
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={modo === "nota"}
            className={cn(aba(modo === "nota"), modo === "nota" && "bg-amber-100 text-amber-950")}
            onClick={() => setModo("nota")}
          >
            <StickyNote className="size-3.5" /> Nota interna
          </button>
        </div>
        {modo === "responder" && (
          <>
            <Button
              type="button"
              variant="fantasma"
              size="icone"
              className="size-9"
              aria-label="Emojis"
              aria-pressed={emojis}
              onClick={() => setEmojis(!emojis)}
            >
              <Smile />
            </Button>
            {dados.conversa.canal.provedor === "evolution" && (
              <GravarVoz
                desligado={enviando}
                aoMandar={async (voz) => {
                  setEnviando(true);
                  const r = await pedir("POST", `/conversas-com-contatos/${id}/mensagens`, {
                    voz: true,
                    arquivo: {
                      nome: "voz.webm",
                      tipo: voz.type || "audio/webm",
                      base64: await emBase64(voz),
                    },
                  });
                  setEnviando(false);
                  aoMandar(r.ok ? undefined : { tipo: "erro", texto: r.mensagem ?? "" });
                }}
              />
            )}
            <label
              className="inline-flex h-9 min-w-0 cursor-pointer items-center gap-1 rounded-md px-2 text-sm text-texto-2 hover:bg-suave hover:text-tinta"
              title="Foto ou documento"
            >
              <Paperclip className="size-4 shrink-0" />
              <span className={cn("truncate", !arquivo && "sr-only sm:not-sr-only")}>
                {arquivo ? arquivo.name : "Anexar"}
              </span>
              <input
                type="file"
                className="sr-only"
                accept="image/png,image/jpeg,image/webp,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
              />
            </label>
            {dados.sugestaoPedida?.pode && (
              <Button
                type="button"
                variant="fantasma"
                size="pequeno"
                // No celular, desce para a linha do "Enviar", com o nome à vista (só o desenho não diria o que faz).
                className="h-9 gap-1 px-2 text-sm font-normal text-texto-2 max-sm:h-11"
                aria-label={dados.sugestoes.length > 0 ? "Sugerir outra resposta" : "Sugerir resposta"}
                title="O agente lê a conversa e escreve uma sugestão. O cliente não vê."
                disabled={escrevendo}
                onClick={async () => {
                  setPedindo(true);
                  await aoPedirSugestao();
                  setPedindo(false);
                }}
              >
                <Sparkles className={cn("text-agente", escrevendo && "motion-safe:animate-pulse")} />
                <span>{dados.sugestoes.length > 0 ? "Sugerir outra" : "Sugerir resposta"}</span>
              </Button>
            )}
          </>
        )}
        <Button
          className="ml-auto max-sm:size-11 max-sm:px-0"
          disabled={enviando || (!texto.trim() && !arquivo)}
          onClick={() => void mandar()}
          title="Ctrl+Enter"
        >
          <Send />
          <span className="max-sm:sr-only">{modo === "nota" ? "Salvar nota" : "Enviar"}</span>
        </Button>
      </div>
    </div>
  );
}

/**
 * A ficha como terceira coluna: aberta por padrão nas telas bem largas (a partir de 1536 px); entre 1280 e 1536 px,
 * fechada para a conversa ter espaço. A escolha da pessoa no computador fica guardada só neste navegador.
 */
const CHAVE_DA_FICHA = "mago.conversas.ficha";
function fichaAbertaNoComeco(): boolean {
  const largura = (px: number) =>
    typeof window !== "undefined" && !!window.matchMedia?.(`(min-width: ${px}px)`).matches;
  if (!largura(1280)) return false;
  let escolha: string | null = null;
  try {
    escolha = localStorage.getItem(CHAVE_DA_FICHA);
  } catch {}
  return escolha === "aberta" ? true : escolha === "recolhida" ? false : largura(1536);
}

/** De quanto em quanto tempo a tela confere se o agente terminou a sugestão pedida (decisão 0150). */
const SUGESTAO_CONFERE_EM_MS = 3000;

/** Perto do fim da conversa (em pixels): quem está aqui acompanha as mensagens novas sem precisar rolar. */
const PERTO_DO_FIM = 120;

/**
 * O chamado da conversa (M11-04): com um chamado em andamento, o link para ele; sem, o botão "Abrir chamado" (para quem
 * pode abrir chamados), que leva as últimas mensagens. Uma conversa tem um chamado em andamento por vez.
 */
function ChamadoDaConversa({
  conversaId,
  versao,
  podeAbrir,
  aoAvisar,
}: {
  conversaId: string;
  versao: number;
  podeAbrir: boolean;
  aoAvisar: (m: Mensagem) => void;
}) {
  const [ativo, setAtivo] = useState<{ id: string; numero: number } | null | undefined>(undefined);
  const [abrindo, setAbrindo] = useState(false);
  const carregar = useCallback(async () => {
    const r = await pedir<{ chamados: { id: string; numero: number; situacao: string }[] }>(
      "GET",
      `/atendimento/chamados?conversaId=${conversaId}&situacao=em_andamento`,
    );
    const ch = r.ok ? r.dados?.chamados[0] : undefined;
    setAtivo(ch ? { id: ch.id, numero: ch.numero } : null);
  }, [conversaId]);
  useEffect(() => {
    void carregar();
  }, [carregar, versao]);

  async function abrir() {
    setAbrindo(true);
    const r = await pedir<{ chamado: { id: string; numero: number }; novo: boolean }>(
      "POST",
      `/atendimento/conversas/${conversaId}/chamado`,
      {},
    );
    setAbrindo(false);
    if (!r.ok || !r.dados) return aoAvisar({ tipo: "erro", texto: r.mensagem ?? "" });
    setAtivo({ id: r.dados.chamado.id, numero: r.dados.chamado.numero });
    aoAvisar({
      tipo: "ok",
      texto: r.dados.novo
        ? `Chamado #${r.dados.chamado.numero} aberto com as últimas mensagens.`
        : `Esta conversa já tem o chamado #${r.dados.chamado.numero}.`,
    });
  }

  if (ativo === undefined) return null;
  if (ativo)
    return (
      <a
        href={`/atendimento/chamados/${ativo.id}`}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-linha px-2.5 text-[13px] font-medium hover:bg-suave"
      >
        <LifeBuoy className="size-4" /> Chamado #{ativo.numero}
      </a>
    );
  if (!podeAbrir) return null;
  return (
    <Button size="pequeno" variant="contorno" disabled={abrindo} onClick={() => void abrir()}>
      <LifeBuoy /> Abrir chamado
    </Button>
  );
}

function ConversaAberta({
  id,
  euId,
  versao,
  digitando,
  respostas,
  aoVoltar,
  chamados,
}: {
  id: string;
  euId: string;
  versao: number;
  digitando: Record<string, number>;
  respostas: RespostaPronta[];
  aoVoltar: () => void;
  /** O que a pessoa pode no atendimento (M11-04): ver o chamado da conversa e abrir um. */
  chamados: { ver: boolean; criar: boolean };
}) {
  const [dados, setDados] = useState<ConversaCompleta | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [verFicha, setVerFicha] = useState(fichaAbertaNoComeco);
  const [passarPara, setPassarPara] = useState("");
  const [tarefa, setTarefa] = useState<string | null>(null);
  const [resumoInteiro, setResumoInteiro] = useState(false);
  const [agentes, setAgentes] = useState<Record<string, string>>({});
  const pessoas = usePessoas();
  // O primeiro nome e a cor de quem escreveu, está com a conversa ou a resolveu vêm com ela, iguais para todos que a
  // veem (decisão 0066). A lista "Passar para..." continua com as pessoas que cada um pode ver.
  const { nomes, posicoes } = useMemo(() => dasPessoasDaConversa(dados?.pessoas), [dados?.pessoas]);

  const carregar = useCallback(async () => {
    const r = await pedir<ConversaCompleta>("GET", `/conversas-com-contatos/${id}`);
    setDados(r.ok ? (r.dados ?? null) : null);
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar, versao]);
  // Os nomes dos agentes, para mostrar quem respondeu (quem não vê os agentes lê "Agente").
  useEffect(() => {
    void listarAgentes().then((r) =>
      setAgentes(r.ok && r.dados ? Object.fromEntries(r.dados.map((a) => [a.id, a.nome])) : {}),
    );
  }, []);

  // Só as mensagens rolam (decisão 0066): o cabeçalho com as ações fica no alto e o campo de resposta embaixo. A
  // conversa abre no fim; o que chega em tempo real desce sozinho só para quem já está no fim. Quem está lendo mais
  // acima fica onde está e vê o aviso "Novas mensagens".
  const rolagem = useRef<HTMLDivElement | null>(null);
  const noFim = useRef(true);
  const [novas, setNovas] = useState(0);
  const marca = dados
    ? `${dados.mensagens.length}|${dados.sugestoes.map((s) => `${s.id}:${s.texto.length}`).join(",")}|${dados.sugestaoPedida?.escrevendo ? "escrevendo" : ""}`
    : "";
  const marcaAnterior = useRef("");
  const irParaOFim = useCallback(() => {
    const el = rolagem.current;
    if (el) el.scrollTop = el.scrollHeight;
    noFim.current = true;
    setNovas(0);
  }, []);
  useLayoutEffect(() => {
    if (!marca || marca === marcaAnterior.current) return;
    const primeiraVez = marcaAnterior.current === "";
    const chegou = !primeiraVez && Number(marca.split("|")[0]) > Number(marcaAnterior.current.split("|")[0]);
    marcaAnterior.current = marca;
    if (primeiraVez || noFim.current) irParaOFim();
    else if (chegou) setNovas((n) => n + 1);
  }, [marca, irParaOFim]);
  function aoRolar() {
    const el = rolagem.current;
    if (!el) return;
    noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < PERTO_DO_FIM;
    if (noFim.current && novas > 0) setNovas(0);
  }

  function trocarFicha() {
    const abrir = !verFicha;
    setVerFicha(abrir);
    if (window.matchMedia?.("(min-width: 1280px)").matches)
      try {
        localStorage.setItem(CHAVE_DA_FICHA, abrir ? "aberta" : "recolhida");
      } catch {}
  }

  // A sugestão pedida pelo botão (decisão 0150): chega em tempo real. O fim sem sugestão não avisa a tela, então ela
  // confere de tempos em tempos enquanto o agente escreve.
  const esperandoSugestao = useRef(false);
  const pedida = dados?.sugestaoPedida;
  useEffect(() => {
    if (!pedida?.escrevendo) return;
    const t = setInterval(() => void carregar(), SUGESTAO_CONFERE_EM_MS);
    return () => clearInterval(t);
  }, [pedida?.escrevendo, carregar]);
  useEffect(() => {
    if (!esperandoSugestao.current || !pedida || pedida.escrevendo) return;
    esperandoSugestao.current = false;
    if (!pedida.semSugestao) return;
    setMensagem({
      tipo: "erro",
      texto: pedida.semSugestao.motivo
        ? `O agente não conseguiu sugerir uma resposta: ${pedida.semSugestao.motivo}`
        : "O agente não escreveu uma sugestão desta vez. Tente de novo ou escreva a resposta.",
    });
  }, [pedida]);
  async function pedirSugestao() {
    setMensagem(null);
    const r = await pedir("POST", `/conversas-com-contatos/${id}/sugestoes`);
    if (r.ok) {
      esperandoSugestao.current = true;
      irParaOFim();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    await carregar();
  }

  async function agir(caminho: string, corpo?: unknown, ok?: string) {
    const r = await pedir("POST", `/conversas-com-contatos/${id}/${caminho}`, corpo);
    setMensagem(r.ok ? (ok ? { tipo: "ok", texto: ok } : null) : { tipo: "erro", texto: r.mensagem ?? "" });
    await carregar();
  }
  async function criarTarefa() {
    if (!dados || !tarefa?.trim()) return;
    const c = dados.conversa;
    const r = await pedir<{ id: string }>("POST", "/tarefas", {
      titulo: tarefa.trim(),
      descricao: `Da conversa com ${c.contatoNome} (${c.canal.nome}): ${window.location.origin}/conversas/${c.id}`,
    });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    await pedir("POST", `/tarefas/${r.dados.id}/contatos`, { contatos: [c.contatoId] });
    setTarefa(null);
    setMensagem({ tipo: "ok", texto: "Tarefa criada e ligada ao contato." });
  }

  if (dados === undefined) return <p className="p-4 text-sm text-texto-2">Carregando...</p>;
  if (!dados) return <p className="p-4 text-sm text-texto-2">Conversa não encontrada.</p>;
  const c = dados.conversa;
  const quemDigita = Object.entries(digitando)
    .filter(([chave, ate]) => chave.startsWith(`${id}:`) && ate > Date.now())
    .map(([chave]) => {
      const pessoaId = chave.split(":")[1] ?? "";
      const daLista = pessoas.find((p) => p.id === pessoaId)?.nome;
      return nomes[pessoaId] ?? (daLista ? primeiroNome(daLista) : "Alguém");
    });
  const resolvida = c.situacao === "resolvida";

  return (
    <div className="relative flex h-full min-h-0">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Conversa aberta">
        {/* O cabeçalho fica sempre à vista: quem é, onde, com quem e as ações. */}
        <header className="grid shrink-0 grid-cols-1 gap-2 border-b border-linha bg-cartao px-3 py-3 md:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="fantasma"
              size="icone"
              className="-ml-1 size-11 shrink-0 md:hidden"
              aria-label="Voltar às conversas"
              onClick={aoVoltar}
            >
              <ArrowLeft />
            </Button>
            <div className="grid min-w-0 flex-1 basis-72 gap-1">
              <h2 className="truncate text-lg font-bold tracking-tight">{c.contatoNome}</h2>
              <EtiquetasDaConversa c={c} euId={euId} nomes={nomes} />
            </div>
            <Button
              variant={verFicha ? "contorno" : "fantasma"}
              size="pequeno"
              className="order-2 h-9 shrink-0 max-md:size-11 max-md:px-0 lg:order-3"
              aria-pressed={verFicha}
              aria-label={verFicha ? "Esconder a ficha do contato" : "Ver a ficha do contato"}
              onClick={trocarFicha}
            >
              {verFicha ? <PanelRightClose /> : <PanelRightOpen />}
              <span className="hidden md:inline">Ficha</span>
            </Button>
            {(dados.pode.editar || chamados.ver) && (
              <div className="order-3 -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-2 overflow-x-auto px-3 pb-0.5 max-md:[&_button]:h-11 max-md:[&_select]:h-11 md:mx-0 md:w-full md:flex-wrap md:overflow-visible md:p-0 lg:order-2 lg:w-auto [&>*]:shrink-0">
                {chamados.ver && (
                  <ChamadoDaConversa
                    conversaId={id}
                    versao={versao}
                    podeAbrir={chamados.criar}
                    aoAvisar={setMensagem}
                  />
                )}
                {dados.pode.editar && !resolvida && c.donoId !== euId && (
                  <Button
                    size="pequeno"
                    onClick={() => void agir("assumir", undefined, "Conversa com você.")}
                  >
                    <Hand /> Assumir
                  </Button>
                )}
                {dados.pode.editar && !resolvida && (
                  <span className="inline-flex items-center gap-1">
                    <select
                      aria-label="Passar para"
                      className="h-8 max-w-44 rounded-md border border-linha bg-cartao px-2 text-[13px]"
                      value={passarPara}
                      onChange={(e) => setPassarPara(e.target.value)}
                    >
                      <option value="">Passar para...</option>
                      {pessoas
                        .filter((p) => p.id !== c.donoId)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nome}
                          </option>
                        ))}
                    </select>
                    {passarPara && (
                      <Button
                        size="pequeno"
                        variant="contorno"
                        onClick={() =>
                          void agir("passar", { pessoaId: passarPara }, "Conversa passada.").then(() =>
                            setPassarPara(""),
                          )
                        }
                      >
                        Passar
                      </Button>
                    )}
                  </span>
                )}
                {dados.pode.editar && !resolvida && dados.canalTemAgente && !c.comAgente && (
                  <Button
                    size="pequeno"
                    variant="contorno"
                    onClick={() => void agir("devolver", undefined, "Conversa com o agente.")}
                  >
                    <Sparkles /> Devolver ao agente
                  </Button>
                )}
                {!dados.pode.editar ? null : resolvida ? (
                  <Button
                    size="pequeno"
                    variant="contorno"
                    onClick={() => void agir("reabrir", undefined, "Conversa reaberta.")}
                  >
                    <RotateCcw /> Reabrir
                  </Button>
                ) : (
                  <Button
                    size="pequeno"
                    variant="contorno"
                    onClick={() => void agir("resolver", undefined, "Conversa resolvida.")}
                  >
                    <CircleCheck /> Resolver
                  </Button>
                )}
                {dados.pode.editar && (
                  <Button
                    size="pequeno"
                    variant="fantasma"
                    aria-expanded={tarefa !== null}
                    onClick={() => setTarefa(tarefa === null ? "" : null)}
                  >
                    <ListPlus /> Criar tarefa
                  </Button>
                )}
              </div>
            )}
          </div>

          {tarefa !== null && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void criarTarefa();
              }}
            >
              <label className="sr-only" htmlFor={`tarefa-${id}`}>
                Título da tarefa
              </label>
              <input
                id={`tarefa-${id}`}
                className="h-9 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-2 text-sm"
                placeholder="O que precisa ser feito"
                value={tarefa}
                onChange={(e) => setTarefa(e.target.value)}
                maxLength={200}
              />
              <Button size="pequeno" className="h-9" type="submit" disabled={!tarefa.trim()}>
                Criar
              </Button>
            </form>
          )}
          {mensagem && <Aviso tipo={mensagem.tipo} texto={mensagem.texto} />}
          {c.passagem && !c.passagem.respondida && !resolvida && (
            <div
              className="grid gap-0.5 rounded-md border border-alerta/40 bg-alerta/10 px-3 py-2 text-sm"
              role="status"
            >
              <p className="font-medium">
                O agente passou para a equipe: {MOTIVOS_DA_PASSAGEM[c.passagem.motivo]}.
                {c.passagem.escaladaEm ? " O gestor já foi avisado." : ""}
              </p>
              {c.passagem.resumo && (
                <button
                  type="button"
                  className={cn(
                    "text-left whitespace-pre-wrap",
                    !resumoInteiro && "line-clamp-1 md:line-clamp-2",
                  )}
                  aria-expanded={resumoInteiro}
                  title={resumoInteiro ? "Mostrar menos" : "Mostrar o resumo inteiro"}
                  onClick={() => setResumoInteiro(!resumoInteiro)}
                >
                  {c.passagem.resumo}
                </button>
              )}
            </div>
          )}
          {c.maisDeUmContato && (
            <p className="text-sm text-alerta">Este número está em mais de um contato.</p>
          )}
          {c.podeSerContatoId && c.podeSerContatoId !== c.contatoId && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-alerta">
              O e-mail ou o telefone que o cliente deixou já está noutro contato.{" "}
              <a className="underline" href={`/contatos/${c.podeSerContatoId}`}>
                Ver o contato
              </a>
              {dados.pode.editar && (
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    void agir("contato", { contatoId: c.podeSerContatoId }, "Conversa ligada ao contato.")
                  }
                >
                  É ele: ligar a conversa
                </button>
              )}
            </p>
          )}
          {c.canal.situacao === "desconectado" && (
            <p className="text-sm text-perigo">O número deste canal está desconectado.</p>
          )}
        </header>

        {/* Só as mensagens rolam. */}
        <div className="relative min-h-0 flex-1">
          <div
            ref={rolagem}
            onScroll={aoRolar}
            className="h-full overflow-y-auto overscroll-contain bg-fundo px-3 py-4 md:px-6"
            data-rolagem-da-conversa=""
          >
            <div className="mx-auto grid max-w-4xl gap-3">
              <Linha
                dados={dados}
                euId={euId}
                nomes={nomes}
                posicoes={posicoes}
                agentes={agentes}
                aoTentar={(mid) => void agir(`mensagens/${mid}/tentar`, undefined, "Mandando de novo.")}
                aoTranscrever={(mid) =>
                  void agir(`mensagens/${mid}/transcrever`, undefined, "Transcrevendo de novo.")
                }
                aoReagir={(mid, emoji) => agir(`mensagens/${mid}/reacao`, { emoji })}
              />
              {quemDigita.length > 0 && (
                <p className="text-sm italic text-texto-2" role="status">
                  {quemDigita.join(", ")} {quemDigita.length > 1 ? "estão" : "está"} respondendo...
                </p>
              )}
              {dados.pode.responder &&
                dados.sugestoes.map((s) => (
                  <Sugestao
                    key={s.id}
                    s={s}
                    conversaId={id}
                    aoMudar={(m) => {
                      setMensagem(m ?? null);
                      void carregar();
                    }}
                  />
                ))}
              {dados.pode.responder && pedida?.escrevendo && (
                <p className="flex items-center gap-1.5 text-sm text-texto-2" role="status">
                  <Sparkles
                    className="size-4 shrink-0 text-agente motion-safe:animate-pulse"
                    aria-hidden="true"
                  />
                  O agente está escrevendo uma sugestão. O cliente não vê.
                </p>
              )}
            </div>
          </div>
          {novas > 0 && (
            <Button
              size="pequeno"
              className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-cartao active:-translate-x-1/2"
              onClick={irParaOFim}
            >
              <ArrowDown /> {novas > 1 ? `${novas} novas mensagens` : "Nova mensagem"}
            </Button>
          )}
        </div>

        {dados.pode.responder && (
          <Escrever
            dados={dados}
            respostas={respostas}
            pessoas={pessoas}
            aoMandar={(m) => {
              setMensagem(m ?? null);
              noFim.current = true;
              void carregar();
            }}
            aoPedirSugestao={pedirSugestao}
          />
        )}
      </section>

      {/* A ficha: terceira coluna no computador grande (recolhível); por cima da conversa nas telas menores. */}
      {verFicha && (
        <div className="absolute inset-0 z-20 border-linha md:left-auto md:w-80 md:border-l md:shadow-cartao xl:static xl:z-auto xl:w-[19rem] xl:shrink-0 xl:shadow-none 2xl:w-[21rem]">
          <Ficha dados={dados} com={comQuem(c, euId, nomes)} aoFechar={trocarFicha} />
        </div>
      )}
    </div>
  );
}

// Respostas prontas -----------------------------------------------------------------------------------------------

function CuidarDasRespostas({ respostas, aoMudar }: { respostas: RespostaPronta[]; aoMudar: () => void }) {
  const [nome, setNome] = useState("");
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  async function criar() {
    const r = await pedir("POST", "/respostas-prontas", {
      nome: nome.trim().toLowerCase(),
      texto: texto.trim(),
    });
    if (!r.ok) return setErro(r.mensagem ?? "");
    setNome("");
    setTexto("");
    setErro(null);
    aoMudar();
  }
  async function apagar(r: RespostaPronta) {
    if (!confirm(`Apagar a resposta /${r.nome}?`)) return;
    await pedir("DELETE", `/respostas-prontas/${r.id}`);
    aoMudar();
  }
  return (
    <details className="max-h-[50%] shrink-0 overflow-y-auto border-t border-linha bg-cartao px-3 py-2.5 text-sm md:px-4">
      <summary className="cursor-pointer font-medium">Respostas prontas</summary>
      <ul className="mt-2 grid gap-1">
        {respostas.map((r) => (
          <li key={r.id} className="flex items-start justify-between gap-2">
            <span>
              <span className="font-medium">/{r.nome}</span>{" "}
              <span className="text-texto-2">{r.texto.slice(0, 80)}</span>
            </span>
            <button type="button" className="text-xs text-perigo" onClick={() => void apagar(r)}>
              Apagar
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-2 grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void criar();
        }}
      >
        <label className="grid gap-1">
          <span className="text-xs text-texto-2">Atalho (sem a barra)</span>
          <input
            className="h-9 rounded-md border border-linha bg-cartao px-2"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={40}
          />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-texto-2">Texto</span>
          <textarea
            className="rounded-md border border-linha bg-cartao p-2"
            rows={2}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            maxLength={4096}
          />
        </label>
        {erro && <Aviso tipo="erro" texto={erro} />}
        <Button size="pequeno" type="submit" disabled={!nome.trim() || !texto.trim()}>
          Criar resposta pronta
        </Button>
      </form>
    </details>
  );
}

export function CaixaDeConversas({
  euId,
  conversaInicial,
  chamados = { ver: false, criar: false },
}: {
  euId: string;
  conversaInicial: string | null;
  /** O que a pessoa pode no atendimento (M11-04): ver o chamado da conversa e abrir um. */
  chamados?: { ver: boolean; criar: boolean };
}) {
  const [aberta, setAberta] = useState<string | null>(conversaInicial);
  const [versao, setVersao] = useState(0);
  const [digitando, setDigitando] = useState<Record<string, number>>({});
  const [respostas, setRespostas] = useState<RespostaPronta[]>([]);
  const [podeCuidar, setPodeCuidar] = useState(false);
  // A visão "E-mails" (M13-06) aparece quando a pessoa vê alguma caixa de e-mail.
  const { caixas, recarregar: recarregarCaixas } = useCaixasDeEmail();
  const [visaoDeEmails, setVisaoDeEmails] = useState(() => location.pathname.startsWith("/conversas/emails"));

  const carregarRespostas = useCallback(async () => {
    const r = await pedir<{ respostas: RespostaPronta[]; podeCuidar: boolean }>("GET", "/respostas-prontas");
    setRespostas(r.dados?.respostas ?? []);
    setPodeCuidar(r.dados?.podeCuidar ?? false);
  }, []);
  useEffect(() => {
    void carregarRespostas();
  }, [carregarRespostas]);

  // Tempo real: a conversa mudou (busca de novo pela rota, que confere a permissão) e "fulano está respondendo".
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  useTempoReal((aviso) => {
    if (aviso.tipo === "digitando") {
      const chave = `${aviso.id}:${aviso.pessoaId}`;
      setDigitando((d) => ({ ...d, [chave]: Date.now() + 8000 }));
      setTimeout(() => setDigitando((d) => ({ ...d })), 8100);
      return;
    }
    if (aviso.tipo === "conversa" || aviso.tipo === "reconectou") {
      if (espera.current) clearTimeout(espera.current);
      espera.current = setTimeout(() => setVersao((v) => v + 1), 300);
    }
  });

  function abrir(id: string | null) {
    setAberta(id);
    history.pushState(null, "", id ? `/conversas/${id}` : "/conversas");
  }

  const temEmail = (caixas?.length ?? 0) > 0;
  const trocar = temEmail && (
    <div
      className="flex shrink-0 gap-1 border-b border-linha bg-cartao px-3 py-1.5"
      role="tablist"
      aria-label="Visão"
    >
      {[
        { id: false, nome: "Conversas" },
        { id: true, nome: "E-mails" },
      ].map((v) => (
        <button
          key={v.nome}
          type="button"
          role="tab"
          aria-selected={visaoDeEmails === v.id}
          onClick={() => {
            setVisaoDeEmails(v.id);
            history.pushState(
              null,
              "",
              v.id ? "/conversas/emails" : aberta ? `/conversas/${aberta}` : "/conversas",
            );
          }}
          className={classeDoFiltro(visaoDeEmails === v.id)}
        >
          {v.nome}
        </button>
      ))}
    </div>
  );
  if (temEmail && visaoDeEmails && caixas)
    return (
      <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)]">
        {trocar}
        <div className="min-h-0 min-w-0">
          <VisaoDeEmails euId={euId} caixas={caixas} aoMudarCaixas={recarregarCaixas} versao={versao} />
        </div>
      </div>
    );

  // A tela inteira na largura e na altura da janela (decisão 0066): a lista à esquerda e a conversa (com a ficha) à
  // direita, cada uma rolando sozinha. No celular, uma de cada vez, com "voltar".
  const principal = (
    <main className="grid h-full min-h-0 md:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)]">
      <div className={cn("min-h-0 border-linha bg-cartao md:border-r", aberta && "hidden md:block")}>
        <Lista
          euId={euId}
          aberta={aberta}
          aoAbrir={(id) => abrir(id)}
          versao={versao}
          rodape={
            podeCuidar && (
              <CuidarDasRespostas respostas={respostas} aoMudar={() => void carregarRespostas()} />
            )
          }
        />
      </div>
      <div className={cn("min-h-0 min-w-0", !aberta && "hidden md:block")}>
        {aberta ? (
          <ConversaAberta
            key={aberta}
            id={aberta}
            euId={euId}
            versao={versao}
            digitando={digitando}
            respostas={respostas}
            aoVoltar={() => abrir(null)}
            chamados={chamados}
          />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-texto-2">
            <span className="grid justify-items-center gap-2">
              <MessagesSquare className="size-8 opacity-60" aria-hidden="true" />
              Escolha uma conversa na lista.
            </span>
          </div>
        )}
      </div>
    </main>
  );
  if (!trocar) return principal;
  return (
    // Com a troca de visão em cima, a grade reparte a altura: a troca no tamanho dela e a tela no resto, sem passar da
    // janela (a caixa de escrever continua à vista).
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)]">
      {trocar}
      <div className="min-h-0 min-w-0">{principal}</div>
    </div>
  );
}

/** O número de conversas esperando a equipe, para o menu (atualiza com o tempo real). Não mostra nada. */
export function ContarConversas({ aoContar }: { aoContar: (n: number) => void }) {
  const contar = useCallback(async () => {
    const r = await pedir<{ esperandoEquipe: number }>("GET", "/conversas-com-contatos-contador");
    aoContar(r.dados?.esperandoEquipe ?? 0);
  }, [aoContar]);
  useEffect(() => {
    void contar();
  }, [contar]);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  useTempoReal((aviso) => {
    if (aviso.tipo !== "conversa" && aviso.tipo !== "reconectou") return;
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void contar(), 1000);
  });
  return null;
}
