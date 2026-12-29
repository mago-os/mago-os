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
import { ArrowUpRight, Send, Sparkles, X } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { EstadoDoMago } from "@/componentes/desenho-do-mago";
import { Mago } from "@/componentes/Mago";
import { Button } from "@/componentes/ui/button";
import { irPara } from "@/navegacao";
import { pedir } from "@/tarefas";
import { PainelDaConversaFalada } from "./ConversaFalada";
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
}

const Contexto = createContext<ValorDaConversaFalada | null>(null);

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
  const [rosto, setRosto] = useState<Rosto>("mago");
  const [ultimaResposta, setUltimaResposta] = useState<string | null>(null);
  const [esperando, setEsperando] = useState(false);
  const [fim, setFim] = useState<string | null>(null);

  const trocarConversa = useCallback((id: string | null) => {
    conversaRef.current = id;
    setConversaId(id);
    if (aberta.current && aberta.current.conversa.id !== id) aberta.current = null;
  }, []);

  const lerConversa = useCallback(async (id: string) => {
    const r = await pedir<ConversaAberta>("GET", `/conversas/${encodeURIComponent(id)}`);
    if (!r.ok || !r.dados) return null;
    aberta.current = r.dados;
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
      const desde = atual?.mensagens.at(-1)?.id ?? null;
      const texto = String(args.texto ?? "")
        .trim()
        .slice(0, 4000);
      const resposta = nome === "pedir_ao_coordenador" && pendente ? respostaDaConfirmacao(texto) : null;
      const decisao =
        nome === "confirmar_acao" || resposta === "sim"
          ? "confirmar"
          : nome === "cancelar_acao" || resposta === "nao"
            ? "cancelar"
            : null;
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
  };
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/**
 * A caixa flutuante (decisão 0144, item C): fora da tela Conversa, com a conversa falada ligada (ou o motivo de ela
 * ter terminado). No computador, no canto de baixo à direita; no celular, uma barra em cima do menu de baixo.
 */
export function CaixaDaConversaFalada({ caminho }: { caminho: string }) {
  const voz = useConversaFalada();
  const [texto, setTexto] = useState("");
  const { estado, ligada, desligar, transcricao } = voz.tempoReal;
  // Depois de encerrar pela caixa, o motivo não precisa aparecer (a pessoa pediu).
  const encerrou = useRef(false);
  useEffect(() => {
    if (ligada) encerrou.current = false;
  }, [ligada]);
  if (caminho === "/conversa") return null;
  const fim = !ligada && voz.fim && !encerrou.current ? voz.fim : null;
  if (!ligada && !fim) return null;
  const voltar = voz.conversaId ? `/conversa?c=${encodeURIComponent(voz.conversaId)}` : "/conversa";

  async function enviar() {
    const t = texto;
    if (!t.trim() || voz.esperando) return;
    setTexto("");
    await voz.escrever(t);
  }

  return (
    <section
      aria-label="Conversa falada com o coordenador"
      className="fixed inset-x-2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 grid gap-2 rounded-lg border border-linha bg-fundo p-3 shadow-lg md:inset-x-auto md:right-4 md:bottom-4 md:w-96"
    >
      {fim ? (
        <div className="flex items-start gap-2">
          <p className="flex-1 text-sm text-texto-2">{fim}</p>
          <button
            type="button"
            onClick={voz.limparFim}
            aria-label="Fechar o aviso da conversa falada"
            className="rounded p-1 text-texto-2 hover:text-texto"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3">
            {voz.rosto === "desligado" ? (
              <Sparkles className="size-10 shrink-0 p-2" aria-hidden="true" />
            ) : (
              <Mago
                tamanho={44}
                personagem={voz.rosto}
                seguirAVoz
                rotulo={`Rosto animado: ${NOMES_DOS_PERSONAGENS[voz.rosto]}`}
                estado={estadoDoRosto(estado, voz.esperando)}
                className="shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              {estado !== "desligado" && (
                <PainelDaConversaFalada
                  estado={estado === "conectando" ? "esperando" : estado}
                  titulo={voz.esperando ? TEXTO_DO_TEMPO_REAL.esperando : TEXTO_DO_TEMPO_REAL[estado]}
                  marca={voz.esperando ? undefined : marcaDoTempoReal(estado)}
                  parcial={transcricao}
                  aoParar={() => {}}
                  aoEncerrar={() => {
                    encerrou.current = true;
                    desligar();
                  }}
                />
              )}
            </div>
          </div>
          {voz.ultimaResposta && (
            <p className="line-clamp-3 text-sm" aria-live="polite">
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
              className="h-9 min-w-0 flex-1 rounded-md border border-linha bg-fundo px-3 text-sm"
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
          <div className="flex justify-end">
            <Button variant="fantasma" size="pequeno" onClick={() => irPara(voltar)}>
              <ArrowUpRight /> Voltar à conversa
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
