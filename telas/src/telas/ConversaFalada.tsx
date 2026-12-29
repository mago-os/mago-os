/**
 * As peças da conversa falada com o coordenador (M12-15, decisão 0133): a faixa do que está acontecendo e o cartão da
 * ação guardada. Desde a decisão 0141, a conversa falada é só pela voz em tempo real paga (VozEmTempoReal.ts): o
 * reconhecimento e a fala do navegador saíram.
 */
import type { ConfirmacaoDeVoz } from "@mago-os/contratos";
import { Check, CircleCheck, Hourglass, Mic, X } from "lucide-react";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";

export type EstadoDaFala = "desligado" | "ouvindo" | "falando" | "esperando";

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
  marca,
}: {
  estado: Exclude<EstadoDaFala, "desligado">;
  parcial: string;
  aoParar(): void;
  aoEncerrar(): void;
  /** M12-16: o texto da faixa na voz em tempo real. */
  titulo?: string;
  /**
   * Pedido do Sandro em 28/12/2026: no fim da frase, uma ampulheta que se mexe enquanto a voz em tempo real conecta, e
   * um ✓ verde quando ela está pronta para ouvir. Quem pediu menos movimento vê a ampulheta parada.
   */
  marca?: "conectando" | "pronta" | undefined;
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
          <span className="flex items-center gap-1.5">
            {titulo ?? TEXTO_DO_ESTADO[estado]}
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
          </span>
          {parcial && <span className="block truncate italic text-texto-2">{parcial}</span>}
        </span>
      </button>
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

/**
 * Decisão 0146: o pedido de aprovação de quem está na conversa vira esta confirmação. Fazer roda a ação na hora (com a
 * mesma conferência de uma aprovação); Não fazer recusa. Sem resposta em 15 minutos, vira pedido comum, com aviso.
 */
export function CartaoDePedidoNaConversa({
  resumo,
  decidindo,
  aoDecidir,
  compacto = false,
}: {
  resumo: string;
  decidindo: boolean;
  aoDecidir(decisao: "fazer" | "nao_fazer"): void;
  compacto?: boolean;
}) {
  return (
    <section
      aria-label="Pedido esperando a sua confirmação"
      className={cn(
        "grid gap-2 rounded-lg border border-alerta/50 bg-cartao p-3",
        !compacto && "max-w-[85%] justify-self-start",
      )}
    >
      <p className="text-xs font-medium text-texto-2">Posso fazer?</p>
      <p className="text-sm">{resumo}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size={compacto ? "pequeno" : "padrao"}
          disabled={decidindo}
          onClick={() => aoDecidir("fazer")}
        >
          <Check /> Fazer
        </Button>
        <Button
          type="button"
          size={compacto ? "pequeno" : "padrao"}
          variant="contorno"
          disabled={decidindo}
          onClick={() => aoDecidir("nao_fazer")}
        >
          <X /> Não fazer
        </Button>
      </div>
    </section>
  );
}
