import { Check, Copy, X } from "lucide-react";
import type * as React from "react";
import { useEffect, useRef, useState } from "react";
import { Button } from "./button";

/** Quanto tempo o botão mostra "Copiado" (ou o aviso de que não copiou) antes de voltar ao normal. */
export const COPIADO_POR_MS = 2000;

type Situacao = "parado" | "copiado" | "falhou";

/**
 * O único botão de copiar do sistema (ajuste de 01/12/2026, decisão 0066): copia o texto para a área de transferência
 * e, por 2 segundos, troca o ícone e o texto para "Copiado" (ou "Não copiou", quando o navegador não deixa). Quem
 * precisa reagir (destacar o texto copiado, avisar como copiar à mão) usa `aoCopiar`.
 */
export function BotaoDeCopiar({
  texto,
  rotulo = "Copiar",
  aoCopiar,
  variant = "contorno",
  size = "pequeno",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick" | "children"> & {
  texto: string;
  rotulo?: string;
  aoCopiar?: (copiou: boolean) => void;
}) {
  const [situacao, setSituacao] = useState<Situacao>("parado");
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (relogio.current && clearTimeout(relogio.current)), []);

  async function copiar() {
    let copiou = false;
    try {
      if (!navigator.clipboard) throw new Error("sem área de transferência");
      await navigator.clipboard.writeText(texto);
      copiou = true;
    } catch {}
    setSituacao(copiou ? "copiado" : "falhou");
    aoCopiar?.(copiou);
    if (relogio.current) clearTimeout(relogio.current);
    relogio.current = setTimeout(() => setSituacao("parado"), COPIADO_POR_MS);
  }

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        data-copiado={situacao === "copiado" ? "" : undefined}
        onClick={() => void copiar()}
        {...props}
      >
        {situacao === "copiado" ? (
          <Check className="text-ok" />
        ) : situacao === "falhou" ? (
          <X className="text-perigo" />
        ) : (
          <Copy />
        )}
        {situacao === "copiado" ? "Copiado" : situacao === "falhou" ? "Não copiou" : rotulo}
      </Button>
      <span className="sr-only" aria-live="polite">
        {situacao === "copiado" ? "Copiado para a área de transferência." : ""}
      </span>
    </>
  );
}
