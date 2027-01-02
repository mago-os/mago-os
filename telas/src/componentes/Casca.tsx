/**
 * Casca do app (M1-10), no design aprovado (proposta v2): menu lateral no computador, menu embaixo no celular
 * com o mago no centro, e no topo o seletor de empresa, o tema e a pessoa.
 */

import { TEXTO_PADRAO_DO_BOTAO_DO_MAGO } from "@mago-os/contratos";
import {
  Building2,
  ClipboardCheck,
  Download,
  Flame,
  FolderKanban,
  House,
  ListChecks,
  LogOut,
  Mic,
  MicOff,
  Monitor,
  MonitorSmartphone,
  Moon,
  PanelsTopLeft,
  Receipt,
  Shield,
  Sun,
  UserRound,
} from "lucide-react";
import type * as React from "react";
import { useEffect, useRef } from "react";
import type { EmpresaMinha, Sessao } from "@/acesso";
import { cn } from "@/lib/utils";
import { irPara } from "@/navegacao";
import { abrirFalarComOSuporte } from "@/suporte";
import { useConversaFaladaOpcional } from "@/telas/ConversaFaladaGlobal";
import { NOME_DO_TEMA, PROXIMO_TEMA, type Tema } from "@/tema";
import { BotaoDoSuporte } from "./FalarComOSuporte";
import { Mago } from "./Mago";
import { CantoDoMenu, IconeDoBotao } from "./MarcaDaEmpresa";
import { Button } from "./ui/button";

export interface ItemDoMenu {
  caminho: string;
  nome: string;
  icone: React.ComponentType<{ className?: string }>;
  /** Um número ao lado (ex.: as conversas esperando a equipe, M8-04); zero ou ausente não aparece. */
  contador?: number;
}

/** O número ao lado do item do menu (até 99+). */
function Contador({ n }: { n?: number | undefined }) {
  if (!n) return null;
  return (
    <span
      className="ml-auto rounded-full bg-alerta px-1.5 text-xs font-semibold text-white"
      title={`${n} esperando`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

export const MENU_DA_PESSOA: ItemDoMenu[] = [
  { caminho: "/", nome: "Início", icone: House },
  { caminho: "/prioridades", nome: "Prioridades", icone: Flame },
  { caminho: "/aprovacoes", nome: "Aprovações", icone: ClipboardCheck },
  { caminho: "/tarefas", nome: "Tarefas", icone: ListChecks },
  { caminho: "/projetos", nome: "Projetos", icone: FolderKanban },
  { caminho: "/paineis", nome: "Painéis", icone: PanelsTopLeft },
  { caminho: "/perfil", nome: "Meu perfil", icone: UserRound },
  { caminho: "/meu-financeiro", nome: "Meu financeiro", icone: Receipt },
  { caminho: "/aparelhos", nome: "Meus aparelhos", icone: MonitorSmartphone },
];

/**
 * O menu da área "Mago Plataforma" (M9-01), só do Dono da plataforma: a administração da plataforma, sem nada de
 * dentro das empresas. Não é uma empresa no banco.
 */
export const MENU_DA_PLATAFORMA: ItemDoMenu[] = [
  { caminho: "/plataforma/empresas", nome: "Empresas", icone: Building2 },
  { caminho: "/plataforma/regras", nome: "Regras da plataforma", icone: Shield },
];

/** Um item do menu pelo endereço (o menu de baixo do celular escolhe alguns). */
const doMenu = (caminho: string) => MENU_DA_PESSOA.find((i) => i.caminho === caminho) as ItemDoMenu;

const ICONE_DO_TEMA = { automatico: Monitor, claro: Sun, escuro: Moon } as const;

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? (partes.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

export function Logo() {
  return (
    <a href="/" className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-md bg-tinta">
        <Mago tamanho={26} cor="sobre-tinta" />
      </span>
      <span className="font-semibold tracking-tight">Mago OS</span>
    </a>
  );
}

export function BotaoDoTema({ tema, aoTrocar }: { tema: Tema; aoTrocar: (t: Tema) => void }) {
  const Icone = ICONE_DO_TEMA[tema];
  return (
    <Button
      variant="fantasma"
      size="icone"
      onClick={() => aoTrocar(PROXIMO_TEMA[tema])}
      aria-label={`Tema: ${NOME_DO_TEMA[tema]}. Trocar para ${NOME_DO_TEMA[PROXIMO_TEMA[tema]]}`}
      title={`Tema: ${NOME_DO_TEMA[tema]}`}
    >
      <Icone />
    </Button>
  );
}

interface PropsDaCasca {
  /** Há empresa aberta e a pessoa conversa com os agentes: o menu pode ligar a conversa falada com um clique. */
  vozRapida?: boolean;
  /** O sino das notificações (M3-06), quando há empresa ativa. */
  sino?: React.ReactNode;
  /** A busca Ctrl+K (M3-09), quando há empresa ativa. */
  busca?: React.ReactNode;
  sessao: Sessao;
  empresas: EmpresaMinha[];
  caminho: string;
  menuExtra?: ItemDoMenu[];
  /** A tela aberta é da área Mago Plataforma (M9-01): o menu mostra só a administração da plataforma. */
  plataforma?: boolean;
  /** A pessoa é o Dono da plataforma: o seletor mostra a Mago Plataforma. */
  dono?: boolean;
  tema: Tema;
  aoTrocarTema: (t: Tema) => void;
  aoTrocarEmpresa: (empresaId: string) => void;
  aoSair: () => void;
  instalar: (() => void) | null;
  /**
   * A tela ocupa exatamente a altura da janela, sem rolar a página: cada parte dela rola sozinha (a caixa de
   * conversas, decisão 0066).
   */
  telaCheia?: boolean;
  children: React.ReactNode;
}

export function Casca(props: PropsDaCasca) {
  const { sessao, empresas, caminho, tema } = props;
  // Ctrl+J (Cmd+J no Mac) abre a conversa com o mago de qualquer tela (M4-02).
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        irPara("/conversa");
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);
  const plataforma = props.plataforma === true;
  // Pedido do Sandro em 29/12/2026: ligar a conversa falada com um clique, de qualquer tela (mini botão de microfone no
  // "Falar com o mago", segurar o mago no celular, ou Ctrl+Shift+J). Só para quem tem a voz em tempo real liberada.
  const voz = useConversaFaladaOpcional();
  const podeVozRapida = !plataforma && props.vozRapida === true;
  const vozRapida = podeVozRapida && voz?.minhaVoz?.tempoReal.liberada ? voz : null;
  const falando = vozRapida?.tempoReal.ligada === true;
  const lerMinhaVoz = voz?.lerMinhaVoz;
  useEffect(() => {
    if (podeVozRapida && lerMinhaVoz) void lerMinhaVoz();
  }, [podeVozRapida, lerMinhaVoz]);
  const ligarRapidoRef = useRef(vozRapida?.ligarRapido);
  ligarRapidoRef.current = vozRapida?.ligarRapido;
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "j" && ligarRapidoRef.current) {
        e.preventDefault();
        void ligarRapidoRef.current();
      }
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, []);
  // Segurar o mago do celular por meio segundo liga a voz (o toque normal continua abrindo a conversa).
  const segurar = useRef<{ timer: number; ligou: boolean } | null>(null);
  const aoApertarOMago = () => {
    if (!vozRapida) return;
    const s = { ligou: false, timer: 0 };
    s.timer = window.setTimeout(() => {
      s.ligou = true;
      navigator.vibrate?.(30);
      void vozRapida.ligarRapido();
    }, 500);
    segurar.current = s;
  };
  const aoSoltarOMago = () => {
    if (segurar.current) window.clearTimeout(segurar.current.timer);
  };
  const menu = plataforma ? MENU_DA_PLATAFORMA : [...MENU_DA_PESSOA, ...(props.menuExtra ?? [])];
  // No celular, a faixa de cima leva as telas do administrador (ou as da plataforma).
  const faixa = plataforma ? MENU_DA_PLATAFORMA : (props.menuExtra ?? []);
  const ativa = empresas.find((e) => e.ativa);
  // O botão "Falar com o mago" da empresa aberta (M9-02): texto e ícone escolhidos pelo administrador.
  const textoDoMago = ativa?.botaoDoMago?.texto || TEXTO_PADRAO_DO_BOTAO_DO_MAGO;
  const iconeDoMago = ativa?.botaoDoMago?.icone ?? "mago";
  const canto = (
    <CantoDoMenu
      empresas={empresas}
      plataforma={plataforma}
      dono={props.dono === true}
      aoTrocar={props.aoTrocarEmpresa}
    />
  );

  return (
    <div
      className={cn(
        "md:grid md:grid-cols-[232px_1fr]",
        props.telaCheia ? "h-dvh overflow-hidden" : "min-h-dvh",
      )}
    >
      {/* Menu lateral (computador) */}
      <aside
        data-menu-lateral
        className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-linha bg-cartao p-4 md:flex"
      >
        <div className="shrink-0">{canto}</div>
        {!plataforma && (
          <div
            className={cn(
              "flex h-10 shrink-0 items-center rounded-md border border-linha text-sm font-medium transition-colors",
              caminho === "/conversa" && "bg-tinta text-sobre-tinta",
            )}
          >
            <a
              href="/conversa"
              title={`${textoDoMago} (Ctrl+J)`}
              className={cn(
                "flex h-full min-w-0 flex-1 items-center gap-3 rounded-md px-3",
                caminho !== "/conversa" && "hover:bg-suave",
              )}
            >
              <IconeDoBotao icone={iconeDoMago} ativo={caminho === "/conversa"} />
              <span className="truncate whitespace-nowrap">{textoDoMago}</span>
            </a>
            {vozRapida && (
              <button
                type="button"
                onClick={() => void vozRapida.ligarRapido()}
                aria-label={falando ? "Encerrar a conversa falada" : "Começar a conversa falada"}
                title={falando ? "Encerrar a conversa falada" : "Começar a conversa falada (Ctrl+Shift+J)"}
                aria-pressed={falando}
                className={cn(
                  "mr-1 grid size-8 shrink-0 place-items-center rounded-md transition-colors",
                  falando
                    ? "bg-perigo/15 text-perigo"
                    : caminho === "/conversa"
                      ? "hover:bg-sobre-tinta/15"
                      : "text-texto-2 hover:bg-suave hover:text-texto",
                )}
              >
                {falando ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </button>
            )}
          </div>
        )}
        {/* O menu rola sozinho quando não cabe na altura da tela: a barra lateral é fixa (sticky) e, nas telas cheias,
            a página não rola, então sem isso os últimos itens ficavam fora de alcance. */}
        <nav
          aria-label="Menu principal"
          className="-mx-1 grid min-h-0 flex-1 content-start gap-1 overflow-y-auto overscroll-contain px-1 pb-2"
        >
          {menu.map((item) => {
            const Icone = item.icone;
            const aqui = item.caminho === "/" ? caminho === "/" : caminho.startsWith(item.caminho);
            return (
              <a
                key={item.caminho}
                href={item.caminho}
                aria-current={aqui ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
                  aqui ? "bg-tinta text-sobre-tinta" : "text-texto-2 hover:bg-suave hover:text-tinta",
                )}
              >
                <Icone className="size-4" />
                {item.nome}
                <Contador n={item.contador} />
              </a>
            );
          })}
        </nav>
      </aside>

      <div
        className={cn(
          "flex min-w-0 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0",
          props.telaCheia ? "h-dvh" : "min-h-dvh",
        )}
      >
        {/* Topo */}
        <header className="sticky top-0 z-10 border-b border-linha bg-cartao/90 pt-[env(safe-area-inset-top)] backdrop-blur">
          <div className="flex h-14 items-center justify-between gap-2 px-4">
            <div className="flex min-w-0 items-center gap-3">
              {/* No celular, o canto da empresa fica no alto (no computador, no menu do lado). */}
              <span className="min-w-0 md:hidden">{canto}</span>
            </div>
            <div className="flex items-center gap-1">
              {props.instalar && (
                <Button
                  variant="fantasma"
                  size="pequeno"
                  onClick={props.instalar}
                  className="hidden sm:inline-flex"
                >
                  <Download />
                  Instalar app
                </Button>
              )}
              {props.busca}
              <BotaoDoSuporte aoAbrir={() => abrirFalarComOSuporte()} />
              {props.sino}
              <BotaoDoTema tema={tema} aoTrocar={props.aoTrocarTema} />
              <a
                href="/perfil"
                className="grid size-8 place-items-center rounded-full bg-suave text-xs font-semibold"
                title={sessao.pessoa.nome}
                aria-label={`Meu perfil: ${sessao.pessoa.nome}`}
              >
                {iniciais(sessao.pessoa.nome)}
              </a>
              <Button variant="fantasma" size="pequeno" onClick={props.aoSair} aria-label="Sair">
                <LogOut />
                <span className="hidden sm:inline">Sair</span>
              </Button>
            </div>
          </div>
        </header>

        {/* No celular, as telas do administrador ficam numa faixa logo abaixo do topo. */}
        {faixa.length > 0 && (
          <nav
            aria-label={plataforma ? "Mago Plataforma" : "Administração"}
            className="flex gap-2 overflow-x-auto border-b border-linha px-4 py-2 md:hidden"
          >
            {faixa.map((item) => (
              <a
                key={item.caminho}
                href={item.caminho}
                aria-current={item.caminho === caminho ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-md border border-linha px-3 py-1.5 text-sm",
                  item.caminho === caminho ? "bg-tinta text-sobre-tinta" : "text-texto-2",
                )}
              >
                {item.nome}
                {item.contador ? ` (${item.contador > 99 ? "99+" : item.contador})` : ""}
              </a>
            ))}
          </nav>
        )}
        {/* Na tela cheia, os avisos de cima (como o de acesso novo) ficam no tamanho deles e a tela fica com o resto da
            altura, sem empurrar a parte de baixo para fora da janela. */}
        <div className={cn("flex-1", props.telaCheia && "flex min-h-0 flex-col")}>{props.children}</div>
      </div>

      {/* Menu de baixo (celular), ao alcance do polegar, com o mago no centro (fora da Mago Plataforma) */}
      {!plataforma && (
        <nav
          aria-label="Menu do celular"
          className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 items-end border-t border-linha bg-cartao/95 px-2 pt-1 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        >
          <ItemDeBaixo item={doMenu("/")} aqui={caminho === "/"} />
          <ItemDeBaixo item={doMenu("/tarefas")} aqui={caminho.startsWith("/tarefas")} />
          <a
            href="/conversa"
            aria-label={vozRapida ? "Fale com o mago (segure para a conversa falada)" : "Fale com o mago"}
            className="mx-auto -mt-5 grid touch-manipulation select-none [-webkit-touch-callout:none]"
            onPointerDown={aoApertarOMago}
            onPointerUp={aoSoltarOMago}
            onPointerLeave={aoSoltarOMago}
            onPointerCancel={aoSoltarOMago}
            onContextMenu={(e) => vozRapida && e.preventDefault()}
            onClick={(e) => {
              // Segurou e ligou a voz: o toque não abre a conversa (a caixa flutuante aparece na tela de agora).
              if (segurar.current?.ligou) e.preventDefault();
              segurar.current = null;
            }}
          >
            <span className="grid size-14 place-items-center rounded-full bg-tinta shadow-lg">
              <Mago tamanho={44} cor="sobre-tinta" />
            </span>
          </a>
          <ItemDeBaixo item={doMenu("/projetos")} aqui={caminho.startsWith("/projetos")} />
          <ItemDeBaixo item={doMenu("/perfil")} aqui={caminho === "/perfil" || caminho === "/aparelhos"} />
        </nav>
      )}
    </div>
  );
}

function ItemDeBaixo({ item, aqui }: { item: ItemDoMenu; aqui: boolean }) {
  const Icone = item.icone;
  return (
    <a
      href={item.caminho}
      aria-current={aqui ? "page" : undefined}
      className={cn(
        "grid min-h-14 place-items-center gap-0.5 py-1 text-[11px] font-medium",
        aqui ? "text-tinta" : "text-texto-2",
      )}
    >
      <Icone className="size-5" />
      {item.nome.replace("Meus ", "").replace("Meu ", "")}
    </a>
  );
}
