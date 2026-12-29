import type { Personagem } from "@mago-os/contratos";
import { useEffect, useRef } from "react";
import { DesenhoDoMago, type EstadoDoMago } from "./desenho-do-mago";
import { nivelDaVoz } from "./nivel-da-voz";
import { DesenhoDeLuz, ROSTOS_DE_LUZ } from "./rostos-de-luz";

interface Props {
  tamanho: number;
  estado?: EstadoDoMago;
  /** "tinta" desenha na cor do texto; "sobre-tinta" é para usar em cima de um fundo cor de tinta. */
  cor?: "tinta" | "sobre-tinta";
  rotulo?: string;
  className?: string;
  /** O rosto da galeria da conversa (decisão 0148). Sem ele, o mago da marca, em pontos, na cor da tinta. */
  personagem?: Personagem;
  /** M12-18: segue o volume de verdade da conversa falada (ouvindo e falando). */
  seguirAVoz?: boolean;
}

/** Aparelho fraco (4 núcleos ou menos, ou pouca memória): menos pontos e 15 quadros por segundo. */
function aparelhoFraco(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2;
}

/** O mago da marca ou um rosto da galeria, animado a 30 quadros por segundo e parado para quem pediu menos movimento. */
export function Mago({
  tamanho,
  estado = "parado",
  cor = "tinta",
  rotulo,
  className,
  personagem,
  seguirAVoz = false,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  // O estado muda sem recomeçar o desenho: o rosto passa de um para o outro sem dar saltos.
  const estadoAtual = useRef(estado);
  useEffect(() => {
    estadoAtual.current = estado;
  }, [estado]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const fraco = tamanho >= 90 && aparelhoFraco();
    const desenho = personagem
      ? new DesenhoDeLuz(canvas, tamanho, ROSTOS_DE_LUZ[personagem], fraco)
      : new DesenhoDoMago(canvas, tamanho, cor === "tinta" ? "--ink" : "--on-ink", fraco);
    const intervalo = fraco ? 66 : 33;
    const nivel = () => (seguirAVoz ? nivelDaVoz(estadoAtual.current) : null);
    const menosMovimento = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visivel = true;
    let ultimo = 0;
    let quadro = 0;
    const observador = new IntersectionObserver(([e]) => {
      visivel = e?.isIntersecting ?? true;
    });
    observador.observe(canvas);
    const laco = (t: number) => {
      if (t - ultimo >= intervalo && visivel && !document.hidden) {
        ultimo = t;
        desenho.desenhar(t, estadoAtual.current, menosMovimento.matches, nivel());
        canvas.dataset.quadros = String(Number(canvas.dataset.quadros ?? 0) + 1);
      }
      quadro = requestAnimationFrame(laco);
    };
    desenho.desenhar(0, estadoAtual.current, menosMovimento.matches);
    if (!menosMovimento.matches) quadro = requestAnimationFrame(laco);
    // Redesenha quando o tema muda (as cores vêm do CSS).
    const redesenhar = () => desenho.desenhar(performance.now(), estadoAtual.current, menosMovimento.matches);
    const tema = new MutationObserver(redesenhar);
    // No tema automático, quem muda é o aparelho.
    const temaDoAparelho = window.matchMedia("(prefers-color-scheme: dark)");
    temaDoAparelho.addEventListener("change", redesenhar);
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      cancelAnimationFrame(quadro);
      observador.disconnect();
      tema.disconnect();
      temaDoAparelho.removeEventListener("change", redesenhar);
    };
  }, [tamanho, cor, personagem, seguirAVoz]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: tamanho, height: tamanho }}
      role={rotulo ? "img" : undefined}
      aria-label={rotulo}
      aria-hidden={rotulo ? undefined : true}
      data-personagem={personagem ?? "mago"}
      data-estado={estado}
    />
  );
}
