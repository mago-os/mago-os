/**
 * O prazo do chamado em cor e em palavras (M11-03): estourado em vermelho, perto (passou do aviso da empresa) em
 * amarelo, parado (esperando o cliente, terceiros ou resolvido) em cinza e dentro do prazo em verde. Vale o prazo da
 * primeira resposta enquanto ela não sai; depois, o da solução.
 */
import type { PrazoDoChamado } from "@mago-os/contratos";

export type CorDoPrazo = "ok" | "perto" | "estourado" | "parado";

export interface EstadoDoPrazo {
  cor: CorDoPrazo;
  texto: string;
}

/** "45 min", "3 h", "2 dias": o tempo até (ou desde) o prazo, arredondado para baixo. */
export function tempoEmPalavras(minutos: number): string {
  const m = Math.max(0, Math.floor(Math.abs(minutos)));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 dia" : `${d} dias`;
}

export function estadoDoPrazo(prazo: PrazoDoChamado | null, agora = new Date()): EstadoDoPrazo | null {
  if (!prazo) return null;
  if (prazo.estourouResposta || prazo.estourouSolucao)
    return { cor: "estourado", texto: prazo.estourouResposta ? "Resposta atrasada" : "Solução atrasada" };
  if (prazo.parado) return { cor: "parado", texto: "Prazo parado" };
  const alvo = prazo.responderAte ?? prazo.resolverAte;
  if (!alvo) return null;
  const minutos = (new Date(alvo).getTime() - agora.getTime()) / 60_000;
  const oQue = prazo.responderAte ? "Responder" : "Resolver";
  if (minutos <= 0) return { cor: "estourado", texto: `${oQue}: venceu há ${tempoEmPalavras(minutos)}` };
  return { cor: prazo.perto ? "perto" : "ok", texto: `${oQue} em ${tempoEmPalavras(minutos)}` };
}

/** As classes de cada cor (o selo da lista e da ficha). */
export const CLASSES_DO_PRAZO: Record<CorDoPrazo, string> = {
  ok: "border-ok/40 bg-ok/10 text-ok-texto",
  perto: "border-alerta/40 bg-alerta/10 text-alerta-texto",
  estourado: "border-perigo/40 bg-perigo/10 text-perigo",
  parado: "border-linha bg-suave text-texto-2",
};
