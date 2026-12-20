import type { Personagem } from "@mago-os/contratos";
import { useEffect, useRef } from "react";
import { DesenhoDoMago, type EstadoDoMago } from "./desenho-do-mago";
import { nivelDaVoz } from "./nivel-da-voz";
import { GALERIA } from "./personagens";

interface Props {
  tamanho: number;
  estado?: EstadoDoMago;
  /** "tinta" desenha na cor do texto; "sobre-tinta" é para usar em cima de um fundo cor de tinta. */
  cor?: "tinta" | "sobre-tinta";
  rotulo?: string;
  className?: string;
  /** M12-18: o personagem da galeria (o mago é o padrão). */
  personagem?: Personagem;
  /** M12-18: segue o volume de verdade da conversa falada (ouvindo e falando). */
  seguirAVoz?: boolean;
}

/** Aparelho fraco (4 núcleos ou menos, ou pouca memória): menos pontos e 15 quadros por segundo. */
function aparelhoFraco(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2;
}

/** O mago em meio-tom, animado a 30 quadros por segundo e parado para quem pediu menos movimento. */
export function Mago({
  tamanho,
  estado = "parado",
  cor = "tinta",
  rotulo,
  className,
  personagem = "mago",
  seguirAVoz = false,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const fraco = tamanho >= 90 && aparelhoFraco();
    const desenho = new DesenhoDoMago(
      canvas,
      tamanho,
      cor === "tinta" ? "--ink" : "--on-ink",
      GALERIA[personagem],
      fraco,
    );
    const intervalo = fraco ? 66 : 33;
    const nivel = () => (seguirAVoz ? nivelDaVoz(estado) : null);
    canvas.dataset.pontos = String(desenho.quantidadeDePontos);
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
        desenho.desenhar(t, estado, menosMovimento.matches, nivel());
        canvas.dataset.quadros = String(Number(canvas.dataset.quadros ?? 0) + 1);
      }
      quadro = requestAnimationFrame(laco);
    };
    desenho.desenhar(0, estado, menosMovimento.matches);
    if (!menosMovimento.matches) quadro = requestAnimationFrame(laco);
    // Redesenha quando o tema muda (as cores vêm do CSS).
    const tema = new MutationObserver(() =>
      desenho.desenhar(performance.now(), estado, menosMovimento.matches),
    );
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      cancelAnimationFrame(quadro);
      observador.disconnect();
      tema.disconnect();
    };
  }, [tamanho, estado, cor, personagem, seguirAVoz]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: tamanho, height: tamanho }}
      role={rotulo ? "img" : undefined}
      aria-label={rotulo}
      aria-hidden={rotulo ? undefined : true}
      data-personagem={personagem}
      data-estado={estado}
    />
  );
}
