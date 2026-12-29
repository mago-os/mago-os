/**
 * A conversa falada com o coordenador acima das telas (decisão 0144, itens B e C). A sessão de voz em tempo real e o
 * caminho dos pedidos até o coordenador moram aqui, no App, e não dentro da tela Conversa: quando o coordenador abre
 * outra tela, a troca é sem recarregar (item A) e a conversa continua. Fora da tela Conversa, a caixa flutuante mostra
 * o rosto, o estado, a última resposta curta, um campo para escrever e os botões "Voltar à conversa" e "Encerrar".
 *
 * As regras da voz não mudam (decisão 0141): quem pode usar, o limite do mês, a reserva, 1 minuto sem fala e as
 * confirmações faladas continuam no servidor e em `VozEmTempoReal.ts`.
 */

import {
  type ConfirmacaoDeVoz,
  type Conversa as ConversaDoContrato,
  caminhoInterno,
  type FerramentaDaVoz,
  falaCurta,
  idiomaDoTexto,
  type MensagemDeConversa,
  type MinhaVoz,
  NOMES_DOS_PERSONAGENS,
  respostaDaConfirmacao,
} from "@mago-os/contratos";
import {
  ArrowUpRight,
  CircleCheck,
  GripHorizontal,
  Hourglass,
  Maximize2,
  Mic,
  Minimize2,
  PhoneOff,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { EstadoDoMago } from "@/componentes/desenho-do-mago";
import { Mago } from "@/componentes/Mago";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";
import { irPara } from "@/navegacao";
import { pedir } from "@/tarefas";
import { CartaoDePedidoNaConversa } from "./ConversaFalada";
import { type EstadoDoTempoReal, useVozEmTempoReal } from "./VozEmTempoReal";

export const TEXTO_DO_TEMPO_REAL: Record<Exclude<EstadoDoTempoReal, "desligado">, string> = {
  conectando: "Conectando a voz em tempo real...",
  ouvindo: "Voz em tempo real. Pode falar.",
  falando: "Falando. Fale por cima para interromper.",
  esperando: "Perguntando ao coordenador...",
};

/** A conversa aberta, como a API devolve. */
export interface ConversaAberta {
  conversa: ConversaDoContrato;
  mensagens: MensagemDeConversa[];
  emAndamento: number;
  /** M12-15: as ações guardadas da conversa falada. */
  confirmacoes?: ConfirmacaoDeVoz[];
  /** Decisão 0146: os pedidos que esperam a minha confirmação aqui (os botões Fazer e Não fazer). */
  pedidos?: PedidoNaConversa[];
}

/** Decisão 0146: o pedido de aprovação que espera a confirmação de quem pediu, na própria conversa. */
export interface PedidoNaConversa {
  id: string;
  resumo: string;
  conferencia: string;
  naConversaAte: string;
}

/** Decisão 0146: Fazer aprova o pedido (a ação roda na hora); Não fazer recusa. O resultado entra na conversa. */
export async function decidirPedidoNaConversa(
  p: PedidoNaConversa,
  decisao: "fazer" | "nao_fazer",
): Promise<string | null> {
  const r = await pedir(
    "POST",
    `/aprovacoes/${encodeURIComponent(p.id)}/decidir`,
    decisao === "fazer"
      ? { decisao: "aprovar", conferencia: p.conferencia }
      : { decisao: "recusar", conferencia: p.conferencia, motivo: "Não fazer, na conversa." },
  );
  return r.ok ? null : (r.mensagem ?? "Não foi possível decidir.");
}

export type Rosto = NonNullable<MinhaVoz["rosto"]>["efetivo"];

/** O que o aparelho fala de uma mensagem do agente: curta, com os detalhes na tela. */
export function textoParaFalar(m: MensagemDeConversa, pendente: ConfirmacaoDeVoz | null): string {
  if (pendente && Date.parse(pendente.criadaEm) <= Date.parse(m.criadaEm))
    return `${pendente.resumo}. Confirma?`;
  return falaCurta(m.texto, idiomaDoTexto(m.texto) ?? "pt");
}

/** O estado do rosto pelo estado da voz: esperando a resposta (ou o coordenador trabalhando) é "pensando". */
export function estadoDoRosto(voz: string, pensando: boolean): EstadoDoMago {
  if (voz === "falando") return "falando";
  if (voz === "conectando" || voz === "esperando" || pensando) return "pensando";
  if (voz === "ouvindo") return "ouvindo";
  return "parado";
}

/** A marca no fim da frase da conversa falada (ampulheta conectando, ✓ pronta para ouvir). */
export const marcaDoTempoReal = (e: EstadoDoTempoReal) =>
  e === "conectando" ? ("conectando" as const) : e === "ouvindo" ? ("pronta" as const) : undefined;

interface ValorDaConversaFalada {
  tempoReal: ReturnType<typeof useVozEmTempoReal>;
  /** A conversa com o coordenador em que a voz fala (nula até o primeiro pedido de uma conversa nova). */
  conversaId: string | null;
  rosto: Rosto;
  /** A última resposta, curta, para a caixa flutuante. */
  ultimaResposta: string | null;
  /** Um pedido escrito na caixa está esperando a resposta. */
  esperando: boolean;
  /** Por que a última conversa falada terminou (some quando a pessoa fecha). */
  fim: string | null;
  limparFim(): void;
  ligar(o: { conversaId: string | null; agenteId: string | null; rosto: Rosto }): void;
  /** A tela Conversa trocou de conversa com a voz ligada: os próximos pedidos vão para ela. */
  usarConversa(conversaId: string | null, agenteId: string | null): void;
  escrever(texto: string): Promise<string | null>;
  /** Recebe cada leitura da conversa (a tela Conversa mostra na hora). Devolve o desligar. */
  assinar(ouvinte: (a: ConversaAberta) => void): () => void;
  /** Decisão 0146: o pedido mais antigo que espera a minha confirmação na conversa da voz (para a caixa). */
  pedido: PedidoNaConversa | null;
  decidirPedido(decisao: "fazer" | "nao_fazer"): Promise<void>;
  /** Pedido do Sandro em 29/12/2026: a voz da pessoa, para o mini botão de microfone do menu (nula até ler). */
  minhaVoz: MinhaVoz | null;
  lerMinhaVoz(): Promise<void>;
  /**
   * Liga (ou desliga) a conversa falada com o coordenador de qualquer tela, numa conversa nova. Quem ainda não aceitou o
   * aviso da voz em tempo real (ou usa "Só texto") vai para a tela Conversa, que mostra o aviso e liga a voz.
   */
  ligarRapido(): Promise<void>;
}

const Contexto = createContext<ValorDaConversaFalada | null>(null);

/** Como useConversaFalada, mas nula fora do provedor (o menu também aparece em telas sem a conversa falada). */
export function useConversaFaladaOpcional(): ValorDaConversaFalada | null {
  return useContext(Contexto);
}

export function useConversaFalada(): ValorDaConversaFalada {
  const v = useContext(Contexto);
  if (!v) throw new Error("useConversaFalada fora do ProvedorDaConversaFalada");
  return v;
}

export function ProvedorDaConversaFalada({ children }: { children: ReactNode }) {
  const [conversaId, setConversaId] = useState<string | null>(null);
  const conversaRef = useRef<string | null>(null);
  const agenteRef = useRef<string | null>(null);
  const aberta = useRef<ConversaAberta | null>(null);
  const ouvintes = useRef(new Set<(a: ConversaAberta) => void>());
  const [rosto, setRosto] = useState<Rosto>("mago_neon");
  const [ultimaResposta, setUltimaResposta] = useState<string | null>(null);
  const [esperando, setEsperando] = useState(false);
  const [fim, setFim] = useState<string | null>(null);
  const [pedido, setPedido] = useState<PedidoNaConversa | null>(null);
  const [minhaVoz, setMinhaVoz] = useState<MinhaVoz | null>(null);

  const trocarConversa = useCallback((id: string | null) => {
    conversaRef.current = id;
    setConversaId(id);
    if (aberta.current && aberta.current.conversa.id !== id) aberta.current = null;
  }, []);

  const lerConversa = useCallback(async (id: string) => {
    const r = await pedir<ConversaAberta>("GET", `/conversas/${encodeURIComponent(id)}`);
    if (!r.ok || !r.dados) return null;
    aberta.current = r.dados;
    if (id === conversaRef.current) setPedido(r.dados.pedidos?.[0] ?? null);
    for (const f of ouvintes.current) f(r.dados);
    return r.dados;
  }, []);

  /** Espera o coordenador responder (sem tarefa em andamento e com mensagem nova) e devolve o que falar. */
  const esperarResposta = useCallback(
    async (id: string, desde: string | null): Promise<string> => {
      for (let i = 0; i < 80; i++) {
        await new Promise((pronto) => window.setTimeout(pronto, 1500));
        const d = await lerConversa(id);
        if (!d) continue;
        const inicio = desde ? d.mensagens.findIndex((m) => m.id === desde) : -1;
        const novas = d.mensagens.slice(inicio + 1).filter((m) => m.autor.tipo !== "pessoa");
        if (d.emAndamento === 0 && novas.length > 0) {
          const pendente = d.confirmacoes?.find((c) => c.situacao === "pendente") ?? null;
          // M12-17 com a decisão 0144: a resposta que leva um lugar abre a tela, e a conversa falada continua.
          const destino = novas.find(
            (m) => m.autor.tipo === "agente" && m.destino && caminhoInterno(m.destino.caminho),
          )?.destino;
          if (destino) irPara(destino.caminho);
          const fala = novas.map((m) => textoParaFalar(m, pendente)).join(" ");
          setUltimaResposta(fala);
          return fala;
        }
      }
      return "O coordenador ainda está trabalhando. A resposta vai aparecer na tela.";
    },
    [lerConversa],
  );

  /** Manda um pedido ao coordenador na conversa da voz (ou começa uma) e espera a resposta. */
  const mandar = useCallback(
    async (texto: string, porVoz: boolean): Promise<string> => {
      const atual = conversaRef.current ? await lerConversa(conversaRef.current) : null;
      const desde = atual?.mensagens.at(-1)?.id ?? null;
      const r = await pedir<{ conversa: ConversaDoContrato; mensagem: MensagemDeConversa }>(
        "POST",
        "/conversas/mensagens",
        {
          ...(conversaRef.current
            ? { conversaId: conversaRef.current }
            : agenteRef.current
              ? { agenteId: agenteRef.current }
              : {}),
          texto,
          ...(porVoz ? { porVoz: true } : {}),
        },
      );
      if (!r.ok || !r.dados) return r.mensagem ?? "Não foi possível enviar.";
      const id = r.dados.conversa.id;
      if (id !== conversaRef.current) trocarConversa(id);
      return esperarResposta(id, id === atual?.conversa.id ? desde : null);
    },
    [esperarResposta, lerConversa, trocarConversa],
  );

  /** As ferramentas do modelo de voz em tempo real: o pedido vai ao coordenador como mensagem falada. */
  const atenderFerramenta = useCallback(
    async (nome: FerramentaDaVoz, args: Record<string, unknown>): Promise<string> => {
      const atual = conversaRef.current ? await lerConversa(conversaRef.current) : null;
      const pendente = atual?.confirmacoes?.find((c) => c.situacao === "pendente") ?? null;
      // Decisão 0146: o pedido que espera a confirmação na conversa também se decide pela voz ("sim" ou "não").
      const pedidoNaConversa = atual?.pedidos?.[0] ?? null;
      const desde = atual?.mensagens.at(-1)?.id ?? null;
      const texto = String(args.texto ?? "")
        .trim()
        .slice(0, 4000);
      const resposta =
        nome === "pedir_ao_coordenador" && (pendente || pedidoNaConversa)
          ? respostaDaConfirmacao(texto)
          : null;
      const decisao =
        nome === "confirmar_acao" || resposta === "sim"
          ? "confirmar"
          : nome === "cancelar_acao" || resposta === "nao"
            ? "cancelar"
            : null;
      if (decisao && !pendente && pedidoNaConversa && atual) {
        const problema = await decidirPedidoNaConversa(
          pedidoNaConversa,
          decisao === "confirmar" ? "fazer" : "nao_fazer",
        );
        if (problema) return problema;
        return esperarResposta(atual.conversa.id, desde);
      }
      if (decisao) {
        if (!pendente) return "Não há nenhuma ação esperando a confirmação.";
        const r = await pedir(
          "POST",
          `/conversas/${encodeURIComponent(pendente.conversaId)}/confirmacoes/${encodeURIComponent(pendente.id)}`,
          { decisao, porVoz: true },
        );
        if (!r.ok) return r.mensagem ?? "Não foi possível decidir.";
        return esperarResposta(pendente.conversaId, desde);
      }
      if (!texto) return "Não entendi o pedido.";
      return mandar(texto, true);
    },
    [esperarResposta, lerConversa, mandar],
  );

  const tempoReal = useVozEmTempoReal({
    ferramenta: atenderFerramenta,
    // Decisão 0141: sem voz paga, a conversa segue por escrito, com o motivo na tela.
    aoTerminar: (f) => setFim(f.motivo),
  });

  const ligarDeVerdade = useRef(tempoReal.ligar);
  ligarDeVerdade.current = tempoReal.ligar;
  // Funções estáveis: a tela Conversa as usa em efeitos.
  const limparFim = useCallback(() => setFim(null), []);
  const ligar = useCallback(
    ({
      conversaId: id,
      agenteId,
      rosto: r,
    }: {
      conversaId: string | null;
      agenteId: string | null;
      rosto: Rosto;
    }) => {
      trocarConversa(id);
      agenteRef.current = agenteId;
      setRosto(r);
      setFim(null);
      setUltimaResposta(null);
      void ligarDeVerdade.current();
    },
    [trocarConversa],
  );
  const usarConversa = useCallback(
    (id: string | null, agenteId: string | null) => {
      if (id !== conversaRef.current) trocarConversa(id);
      agenteRef.current = agenteId;
    },
    [trocarConversa],
  );
  const escrever = useCallback(
    async (texto: string) => {
      const limpo = texto.trim().slice(0, 4000);
      if (!limpo) return null;
      setEsperando(true);
      try {
        return await mandar(limpo, false);
      } finally {
        setEsperando(false);
      }
    },
    [mandar],
  );
  const decidirPedido = useCallback(
    async (decisao: "fazer" | "nao_fazer") => {
      const id = conversaRef.current;
      if (!pedido || !id) return;
      setEsperando(true);
      try {
        const desde = aberta.current?.mensagens.at(-1)?.id ?? null;
        const problema = await decidirPedidoNaConversa(pedido, decisao);
        if (problema) setUltimaResposta(problema);
        else await esperarResposta(id, desde);
        await lerConversa(id);
      } finally {
        setEsperando(false);
      }
    },
    [esperarResposta, lerConversa, pedido],
  );
  const lerMinhaVoz = useCallback(async () => {
    const r = await pedir<MinhaVoz>("GET", "/voz/minha");
    if (r.ok && r.dados) setMinhaVoz(r.dados);
  }, []);
  const ligarRapido = useCallback(async () => {
    if (tempoReal.ligada) return tempoReal.desligar();
    const r = await pedir<MinhaVoz>("GET", "/voz/minha");
    if (!r.ok || !r.dados) return irPara("/conversa");
    setMinhaVoz(r.dados);
    if (!r.dados.tempoReal.liberada) return irPara("/conversa");
    if (r.dados.preferencia !== "tempo_real" || !r.dados.avisoAceito) return irPara("/conversa?falar=1");
    ligar({ conversaId: null, agenteId: null, rosto: r.dados.rosto?.efetivo ?? "mago_neon" });
  }, [ligar, tempoReal]);
  const assinar = useCallback((ouvinte: (a: ConversaAberta) => void) => {
    ouvintes.current.add(ouvinte);
    return () => {
      ouvintes.current.delete(ouvinte);
    };
  }, []);

  const valor: ValorDaConversaFalada = {
    tempoReal,
    conversaId,
    rosto,
    ultimaResposta,
    esperando,
    fim,
    limparFim,
    ligar,
    usarConversa,
    escrever,
    assinar,
    pedido,
    decidirPedido,
    minhaVoz,
    lerMinhaVoz,
    ligarRapido,
  };
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/** A posição que a pessoa escolheu para a caixa (guardada no aparelho). Nula: o canto padrão. */
interface Posicao {
  x: number;
  y: number;
}
const CHAVE_DA_POSICAO = "mago:caixa-da-conversa-falada";
const CHAVE_MINIMIZADA = "mago:caixa-da-conversa-falada-minimizada";
/** A posição da caixa minimizada, guardada à parte: cada tamanho fica onde a pessoa deixou. */
const CHAVE_DA_POSICAO_MINIMIZADA = "mago:caixa-da-conversa-falada-minimizada-posicao";
/** O estado em uma palavra, lido por quem usa leitor de tela na caixa minimizada. */
const ESTADO_CURTO: Record<Exclude<EstadoDoTempoReal, "desligado">, string> = {
  conectando: "Conectando",
  ouvindo: "Ouvindo",
  falando: "Falando",
  esperando: "Pensando",
};
/** Quanto dura o voo da caixa entre o tamanho cheio e o minimizado. */
const DURACAO_DO_VOO = 480;

/** Onde termina o menu lateral (no computador), para a caixa minimizada não cobrir os itens dele. Zero no celular. */
function fimDoMenuLateral(): number {
  const r = document.querySelector("[data-menu-lateral]")?.getBoundingClientRect();
  return r && r.width > 0 ? r.right : 0;
}
const MARGEM = 8;

function lerPosicao(chave = CHAVE_DA_POSICAO): Posicao | null {
  try {
    const p = JSON.parse(localStorage.getItem(chave) ?? "null") as Posicao | null;
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}

/** Mantém a caixa inteira dentro da tela (a janela pode ter mudado de tamanho). */
function dentroDaTela(p: Posicao, caixa: HTMLElement | null): Posicao {
  const largura = caixa?.offsetWidth ?? 0;
  const altura = caixa?.offsetHeight ?? 0;
  return {
    x: Math.min(Math.max(MARGEM, p.x), Math.max(MARGEM, window.innerWidth - largura - MARGEM)),
    y: Math.min(Math.max(MARGEM, p.y), Math.max(MARGEM, window.innerHeight - altura - MARGEM)),
  };
}

/**
 * A caixa flutuante (decisão 0144, item C): fora da tela Conversa, com a conversa falada ligada (ou o motivo de ela
 * ter terminado). No computador, no canto de baixo à direita; no celular, em cima do menu de baixo. Pedido do Sandro em
 * 29/12/2026: o rosto maior, no alto e no centro; os textos inteiros, sem cortar; e a caixa pode ser arrastada pela
 * barra de cima (ou movida pelas setas do teclado), e a posição fica guardada no aparelho. Dois toques na barra a
 * devolvem ao canto. Também pedido dele no mesmo dia: o botão de minimizar deixa a caixa com 1/4 do tamanho (metade da
 * largura e da altura), só com o rosto e os botões de voltar à conversa, encerrar e maximizar, e ela voa para o canto de
 * baixo à esquerda (o voo é pulado para quem pediu menos movimento no aparelho).
 */
export function CaixaDaConversaFalada({ caminho }: { caminho: string }) {
  const voz = useConversaFalada();
  const [texto, setTexto] = useState("");
  const { estado, ligada, desligar, transcricao } = voz.tempoReal;
  const [posicaoCheia, setPosicaoCheia] = useState<Posicao | null>(() => lerPosicao());
  const [posicaoMinimizada, setPosicaoMinimizada] = useState<Posicao | null>(() =>
    lerPosicao(CHAVE_DA_POSICAO_MINIMIZADA),
  );
  // Minimizada: só o rosto e três botões, no canto de baixo à esquerda.
  const [minimizada, setMinimizada] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_MINIMIZADA) === "1";
    } catch {
      return false;
    }
  });
  // Cada tamanho tem a sua posição (pedido do Sandro em 29/12/2026: a minimizada também se arrasta).
  const posicao = minimizada ? posicaoMinimizada : posicaoCheia;
  const setPosicao = minimizada ? setPosicaoMinimizada : setPosicaoCheia;
  const caixa = useRef<HTMLElement | null>(null);
  // Onde a caixa estava antes de minimizar ou maximizar, para o voo sair dali (técnica FLIP).
  const origemDoVoo = useRef<DOMRect | null>(null);
  // A caixa minimizada fica logo depois do menu lateral (no computador), no canto de baixo à esquerda.
  const [depoisDoMenu, setDepoisDoMenu] = useState(0);
  useEffect(() => {
    if (!minimizada) return;
    const medir = () => setDepoisDoMenu(fimDoMenuLateral());
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [minimizada]);
  function minimizar(sim: boolean) {
    origemDoVoo.current = caixa.current?.getBoundingClientRect() ?? null;
    if (sim) setDepoisDoMenu(fimDoMenuLateral());
    setMinimizada(sim);
    try {
      if (sim) localStorage.setItem(CHAVE_MINIMIZADA, "1");
      else localStorage.removeItem(CHAVE_MINIMIZADA);
    } catch {
      // Sem armazenamento: vale até recarregar.
    }
  }
  // O voo: a caixa nasce no lugar e no tamanho novos e anda de onde estava até lá, encolhendo ou crescendo.
  useLayoutEffect(() => {
    const de = origemDoVoo.current;
    const el = caixa.current;
    origemDoVoo.current = null;
    if (!de || !el || typeof el.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const para = el.getBoundingClientRect();
    if (!para.width || !para.height) return;
    el.animate(
      [
        {
          transformOrigin: "top left",
          transform: `translate(${de.left - para.left}px, ${de.top - para.top}px) scale(${de.width / para.width}, ${de.height / para.height})`,
          opacity: 0.85,
        },
        { transformOrigin: "top left", transform: "none", opacity: 1 },
      ],
      { duration: DURACAO_DO_VOO, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [minimizada]);
  const arrasto = useRef<{ dx: number; dy: number; x0: number; y0: number; moveu: boolean } | null>(null);
  // Dois toques sem arrastar voltam ao canto. Contado aqui, e não pelo "dblclick", que o celular nem sempre manda.
  const ultimoToque = useRef(0);
  // Depois de encerrar pela caixa, o motivo não precisa aparecer (a pessoa pediu).
  const [encerrou, setEncerrou] = useState(false);
  useEffect(() => {
    if (ligada) setEncerrou(false);
  }, [ligada]);
  // A janela mudou de tamanho (ou o celular virou): a caixa volta para dentro da tela.
  useEffect(() => {
    if (!posicao) return;
    const ajustar = () => setPosicao((p) => (p ? dentroDaTela(p, caixa.current) : p));
    ajustar();
    window.addEventListener("resize", ajustar);
    return () => window.removeEventListener("resize", ajustar);
  }, [posicao === null, minimizada]);

  if (caminho === "/conversa") return null;
  const fim = !ligada && voz.fim && !encerrou ? voz.fim : null;
  if (!ligada && !fim) return null;
  const voltar = voz.conversaId ? `/conversa?c=${encodeURIComponent(voz.conversaId)}` : "/conversa";

  function guardar(p: Posicao | null) {
    setPosicao(p);
    try {
      const chave = minimizada ? CHAVE_DA_POSICAO_MINIMIZADA : CHAVE_DA_POSICAO;
      if (p) localStorage.setItem(chave, JSON.stringify(p));
      else localStorage.removeItem(chave);
    } catch {
      // Sem armazenamento (aba privada): a posição vale só até recarregar.
    }
  }
  function aoApertar(e: React.PointerEvent<HTMLElement>) {
    if (e.button !== 0 || (e.target as Element).closest("button:not([data-alca])")) return;
    const r = caixa.current?.getBoundingClientRect();
    if (!r) return;
    arrasto.current = {
      dx: e.clientX - r.left,
      dy: e.clientY - r.top,
      x0: e.clientX,
      y0: e.clientY,
      moveu: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function aoMover(e: React.PointerEvent<HTMLElement>) {
    const a = arrasto.current;
    if (!a) return;
    if (!a.moveu && Math.hypot(e.clientX - a.x0, e.clientY - a.y0) < 5) return;
    a.moveu = true;
    setPosicao(dentroDaTela({ x: e.clientX - a.dx, y: e.clientY - a.dy }, caixa.current));
  }
  function aoSoltar() {
    const a = arrasto.current;
    if (!a) return;
    arrasto.current = null;
    if (!a.moveu) {
      const agora = Date.now();
      if (agora - ultimoToque.current < 450) {
        ultimoToque.current = 0;
        return guardar(null);
      }
      ultimoToque.current = agora;
      return;
    }
    setPosicao((p) => {
      if (p) guardar(p);
      return p;
    });
  }
  function aoTeclar(e: React.KeyboardEvent<HTMLElement>) {
    const passo = e.shiftKey ? 64 : 16;
    const d = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] }[
      e.key
    ];
    if (e.key === "Escape" || e.key === "Home") {
      e.preventDefault();
      return guardar(null);
    }
    if (!d) return;
    e.preventDefault();
    const r = caixa.current?.getBoundingClientRect();
    if (!r) return;
    guardar(dentroDaTela({ x: r.left + (d[0] ?? 0), y: r.top + (d[1] ?? 0) }, caixa.current));
  }
  async function enviar() {
    const t = texto;
    if (!t.trim() || voz.esperando) return;
    setTexto("");
    await voz.escrever(t);
  }
  const titulo = voz.esperando
    ? TEXTO_DO_TEMPO_REAL.esperando
    : estado === "desligado"
      ? ""
      : TEXTO_DO_TEMPO_REAL[estado];
  const marca = voz.esperando ? undefined : marcaDoTempoReal(estado);
  const encerrar = () => {
    setEncerrou(true);
    desligar();
  };

  if (minimizada && !fim) {
    return (
      <section
        ref={caixa}
        aria-label="Conversa falada com o coordenador"
        style={
          posicao
            ? { left: posicao.x, top: posicao.y }
            : depoisDoMenu
              ? { left: depoisDoMenu + 16 }
              : undefined
        }
        className={cn(
          "fixed z-40 grid w-44 cursor-grab touch-none justify-items-center gap-2 rounded-xl border border-linha bg-fundo p-2 shadow-xl select-none active:cursor-grabbing md:w-52",
          !posicao && "bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-2 md:bottom-4 md:left-4",
        )}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
      >
        {/* Segure em qualquer lugar fora dos botões e arraste; setas do teclado na alça; dois toques voltam ao canto. */}
        <button
          type="button"
          data-alca
          onKeyDown={aoTeclar}
          aria-label="Mover a caixa (arraste, ou use as setas; Esc volta ao canto)"
          title="Arraste para mover. Dois toques voltam ao canto."
          className="absolute top-1 left-1 rounded p-1 text-texto-2 hover:text-texto"
        >
          <GripHorizontal className="size-4" />
        </button>
        {voz.rosto === "desligado" ? (
          <Sparkles className="size-12 p-2" aria-hidden="true" />
        ) : (
          <Mago
            tamanho={72}
            personagem={voz.rosto}
            seguirAVoz
            rotulo={`Rosto animado: ${NOMES_DOS_PERSONAGENS[voz.rosto]}`}
            estado={estadoDoRosto(estado, voz.esperando)}
          />
        )}
        {estado !== "desligado" && (
          <span className="sr-only" aria-live="polite">
            {voz.esperando ? ESTADO_CURTO.esperando : ESTADO_CURTO[estado]}
          </span>
        )}
        <div className="flex items-center gap-1">
          <Button
            variant="fantasma"
            size="icone"
            aria-label="Voltar à conversa"
            title="Voltar à conversa"
            onClick={() => irPara(voltar)}
          >
            <ArrowUpRight />
          </Button>
          <Button
            variant="fantasma"
            size="icone"
            aria-label="Encerrar"
            title="Encerrar a conversa falada"
            onClick={encerrar}
          >
            <PhoneOff />
          </Button>
          <Button
            variant="fantasma"
            size="icone"
            aria-label="Maximizar a caixa"
            title="Maximizar a caixa"
            onClick={() => minimizar(false)}
          >
            <Maximize2 />
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={caixa}
      aria-label="Conversa falada com o coordenador"
      style={posicao ? { left: posicao.x, top: posicao.y } : undefined}
      className={cn(
        "fixed z-40 flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] flex-col rounded-xl border border-linha bg-fundo shadow-xl md:w-[26rem]",
        !posicao &&
          "inset-x-2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:inset-x-auto md:right-4 md:bottom-4",
      )}
    >
      {/* A barra de cima: segure e arraste para mover; setas do teclado também; dois toques voltam ao canto. */}
      <div
        role="toolbar"
        aria-label="Barra da conversa falada"
        className="flex cursor-grab touch-none items-center gap-2 border-b border-linha px-3 py-1.5 select-none active:cursor-grabbing"
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
      >
        <button
          type="button"
          data-alca
          onKeyDown={aoTeclar}
          aria-label="Mover a caixa (arraste, ou use as setas; Esc volta ao canto)"
          title="Arraste para mover. Dois toques voltam ao canto."
          className="rounded p-1 text-texto-2 hover:text-texto"
        >
          <GripHorizontal className="size-4" />
        </button>
        <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm font-semibold">
          {voz.minhaVoz?.nomeDoCoordenador?.efetivo ?? "Coordenador"}
        </span>
        {!fim && (
          <button
            type="button"
            onClick={() => minimizar(true)}
            aria-label="Minimizar a caixa"
            title="Minimizar a caixa"
            className="rounded p-1 text-texto-2 hover:text-texto"
          >
            <Minimize2 className="size-4" />
          </button>
        )}
        {fim ? (
          <button
            type="button"
            onClick={voz.limparFim}
            aria-label="Fechar o aviso da conversa falada"
            className="rounded p-1 text-texto-2 hover:text-texto"
          >
            <X className="size-4" />
          </button>
        ) : (
          <Button variant="contorno" size="pequeno" onClick={encerrar}>
            Encerrar
          </Button>
        )}
      </div>

      {fim ? (
        <p className="p-3 text-sm text-texto-2">{fim}</p>
      ) : (
        <div className="grid min-h-0 gap-3 overflow-y-auto p-3">
          <div className="grid justify-items-center gap-1 text-center">
            {voz.rosto === "desligado" ? (
              <Sparkles className="size-14 p-2" aria-hidden="true" />
            ) : (
              <Mago
                tamanho={112}
                personagem={voz.rosto}
                seguirAVoz
                rotulo={`Rosto animado: ${NOMES_DOS_PERSONAGENS[voz.rosto]}`}
                estado={estadoDoRosto(estado, voz.esperando)}
              />
            )}
            <p className="flex items-center justify-center gap-1.5 text-sm" aria-live="polite">
              <Mic className={cn("size-4 shrink-0", estado === "ouvindo" && "animate-pulse text-tinta")} />
              {titulo}
              {marca === "conectando" && (
                <Hourglass
                  className="size-4 shrink-0 text-tinta motion-safe:animate-spin"
                  aria-label="Conectando"
                  role="img"
                />
              )}
              {marca === "pronta" && (
                <CircleCheck className="size-4 shrink-0 text-ok" aria-label="Conectada" role="img" />
              )}
            </p>
            {transcricao && <p className="text-sm text-texto-2 italic">{transcricao}</p>}
          </div>
          {voz.pedido && (
            <CartaoDePedidoNaConversa
              compacto
              resumo={voz.pedido.resumo}
              decidindo={voz.esperando}
              aoDecidir={(d) => void voz.decidirPedido(d)}
            />
          )}
          {voz.ultimaResposta && (
            <p
              className="max-h-48 overflow-y-auto rounded-md bg-suave p-2 text-sm whitespace-pre-line"
              aria-live="polite"
            >
              {voz.ultimaResposta}
            </p>
          )}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void enviar();
            }}
          >
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Escreva ao coordenador"
              aria-label="Escrever ao coordenador"
              maxLength={4000}
              className="h-10 min-w-0 flex-1 rounded-md border border-linha bg-fundo px-3 text-sm"
            />
            <Button
              type="submit"
              size="icone"
              aria-label="Enviar ao coordenador"
              disabled={!texto.trim() || voz.esperando}
            >
              <Send />
            </Button>
          </form>
          <Button
            variant="fantasma"
            size="pequeno"
            className="justify-self-center"
            onClick={() => irPara(voltar)}
          >
            <ArrowUpRight /> Voltar à conversa
          </Button>
        </div>
      )}
    </section>
  );
}
