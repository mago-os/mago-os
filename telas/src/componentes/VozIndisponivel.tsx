import { TriangleAlert } from "lucide-react";

/**
 * Por que a voz em tempo real está indisponível, em destaque (28/12/2026, pedido do Sandro): no Perfil e na tela
 * Conversa, num quadro de aviso, e não em letra pequena. Quando o motivo é o limite do mês e a pessoa pode mudá-lo, leva
 * a Agentes › Voz.
 */
export function VozIndisponivel({
  motivo,
  podeMudarOLimite = false,
  porEscrito = false,
}: {
  motivo: string;
  podeMudarOLimite?: boolean;
  /** Na tela Conversa: diz que a conversa segue por escrito. */
  porEscrito?: boolean;
}) {
  const doLimite = /limite/i.test(motivo);
  return (
    // Uma região com nome (e não role="status"): o aviso fica parado na tela, não é uma notícia que acabou de chegar.
    <section
      aria-label="Voz em tempo real indisponível"
      className="flex items-start gap-2 rounded-md border border-alerta/40 bg-alerta/10 px-3 py-2 text-sm text-alerta-texto"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {motivo}
        {porEscrito && " A conversa segue por escrito."}
        {doLimite && podeMudarOLimite && (
          <>
            {" "}
            <a href="/agentes/voz" className="font-medium underline underline-offset-2">
              Mudar o limite em Agentes › Voz
            </a>
          </>
        )}
      </span>
    </section>
  );
}
