/**
 * A galeria do rosto animado da conversa (decisão 0148): desenhos em cor e luz, com motor próprio. O mago da marca, em
 * pontos, fica em `desenho-do-mago.ts`. O mago neon e a rede neural vieram das imagens do Sandro (29/12/2026); os outros seguem a mesma
 * linha. Tudo é código no aparelho, sem imagem de fora, sem IA nem servidor. As figuras são inventadas, sem imitar
 * ninguém nem personagem que já existe.
 *
 * Cada rosto desenha no quadrado de -1 a 1 (y para baixo), dentro do círculo de raio 1, a partir do `QuadroDoRosto`:
 * o quanto está ouvindo, pensando e falando (de 0 a 1, com passagem suave) e o volume do microfone e da voz.
 */
import type { Personagem } from "@mago-os/contratos";
import type { EstadoDoMago } from "./desenho-do-mago";

export interface QuadroDoRosto {
  /** O tempo, em segundos. */
  t: number;
  /** Anda mais depressa quando pensa ou fala, sem dar saltos ao mudar de estado (em radianos). */
  fase: number;
  ouvir: number;
  pensar: number;
  falar: number;
  /** O volume do microfone enquanto ouve, de 0 a 1. */
  som: number;
  /** O volume da voz enquanto fala, de 0 a 1. */
  voz: number;
  /** 1 com o olho aberto; perto de 0 na piscada. */
  piscar: number;
  /** De 0,35 (ícone ou aparelho fraco) a 1 (tamanho grande): menos linhas e pontos quando ninguém os veria. */
  detalhe: number;
}

export interface RostoDeLuz {
  /** Feito só de luz: no tema claro, ganha um disco escuro atrás, para o brilho aparecer. */
  precisaDeFundo: boolean;
  desenhar(ctx: CanvasRenderingContext2D, q: QuadroDoRosto): void;
}

type Cor = readonly [number, number, number];
type Ponto = readonly [number, number];
const VOLTA = Math.PI * 2;

const limitar = (v: number) => Math.min(1, Math.max(0, v));
const entre = (a: number, b: number, k: number) => a + (b - a) * k;
function suave(e0: number, e1: number, v: number): number {
  const t = limitar((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
const rgba = (c: Cor, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${limitar(a).toFixed(3)})`;
const mistura = (a: Cor, b: Cor, k: number): Cor => [
  Math.round(entre(a[0], b[0], k)),
  Math.round(entre(a[1], b[1], k)),
  Math.round(entre(a[2], b[2], k)),
];
/** Um número de 0 a 1 que parece sorteado, mas é sempre o mesmo para o mesmo `n`. */
function sorteio(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
const resto = (v: number, m = 1) => ((v % m) + m) % m;

/** Uma luz redonda que se apaga para fora. */
function luz(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, cor: Cor, a: number): void {
  if (a <= 0.004 || r <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(cor, a));
  g.addColorStop(0.35, rgba(cor, a * 0.45));
  g.addColorStop(1, rgba(cor, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, VOLTA);
  ctx.fill();
}

function disco(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, VOLTA);
}

function gradiente(
  ctx: CanvasRenderingContext2D,
  de: Ponto,
  ate: Ponto,
  paradas: readonly (readonly [number, string])[],
): CanvasGradient {
  const g = ctx.createLinearGradient(de[0], de[1], ate[0], ate[1]);
  for (const [onde, cor] of paradas) g.addColorStop(onde, cor);
  return g;
}

// ------------------------------------------------------------------------------------------------- Mago neon

/** O anel do mago, no espaço da imagem de origem (383 x 502): o centro, a inclinação e os dois contornos. */
const ANEL = { x: 194, y: 345, cos: Math.cos(-0.262), sen: Math.sin(-0.262) };
function noAnel(ang: number, a: number, b: number): Ponto {
  const u = a * Math.cos(ang);
  const v = b * Math.sin(ang);
  return [ANEL.x + u * ANEL.cos - v * ANEL.sen, ANEL.y + u * ANEL.sen + v * ANEL.cos];
}
const VIOLETA: Cor = [139, 44, 255];
const OURO: Cor = [255, 178, 44];

function trechoDoAnel(ctx: CanvasRenderingContext2D, de: number, ate: number): void {
  const passos = Math.max(6, Math.round(Math.abs(ate - de) * 9));
  ctx.beginPath();
  for (let i = 0; i <= passos; i++) {
    const [x, y] = noAnel(entre(de, ate, i / passos), 191, 60);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = passos; i >= 0; i--) {
    const [x, y] = noAnel(entre(de, ate, i / passos), 165, 39);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

const MAGO_NEON: RostoDeLuz = {
  precisaDeFundo: false,
  desenhar(ctx, q) {
    const energia = Math.max(q.som, q.voz);
    // A aura atrás da cabeça acompanha o volume de quem fala.
    luz(ctx, 0, 0.1, 0.98, VIOLETA, 0.12 + 0.3 * energia + 0.08 * q.pensar);
    ctx.save();
    ctx.scale(1 / 262, 1 / 262);
    ctx.translate(-194, -262 + 3 * Math.sin(q.t * 1.5));
    const queixo = 26 * q.voz + 2 * q.falar;

    // A esfera de luz dá a volta no anel; atrás da cabeça, é desenhada antes dela.
    const ang = 1.36 + q.fase;
    const atras = Math.sin(ang) < 0;
    const esfera = () => {
      const rastro = 7;
      for (let i = rastro; i >= 1; i--) {
        const [x, y] = noAnel(ang - i * (0.05 + 0.07 * q.pensar), 178, 49.5);
        luz(ctx, x, y, 22 - i * 1.6, OURO, (0.06 + 0.3 * q.pensar) * (1 - i / (rastro + 1)));
      }
      const [x, y] = noAnel(ang, 178, 49.5);
      const r = (atras ? 15 : 20) * (1 + 0.22 * energia);
      luz(ctx, x, y, r * 2.6, OURO, 0.55 + 0.4 * energia);
      const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
      g.addColorStop(0, "#fff6d2");
      g.addColorStop(0.45, "#ffcf5c");
      g.addColorStop(1, "#f59a12");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, VOLTA);
      ctx.fill();
    };
    const corDoAnel = gradiente(
      ctx,
      [10, 400],
      [378, 300],
      [
        [0, "#8b2cf0"],
        [0.28, "#6a24dc"],
        [0.7, "#4a22e0"],
        [1, "#5b3cff"],
      ],
    );
    // As duas pontas do anel que passam por trás (entram um pouco por baixo da frente, para não aparecer emenda).
    ctx.fillStyle = corDoAnel;
    trechoDoAnel(ctx, Math.PI - 0.06, Math.PI + 1.02);
    ctx.fill();
    trechoDoAnel(ctx, -0.84, 0.06);
    ctx.fill();
    if (atras) esfera();

    // A parte de baixo da aba, na sombra.
    ctx.fillStyle = gradiente(
      ctx,
      [19, 0],
      [374, 0],
      [
        [0, "#5a1bb0"],
        [0.3, "#26084e"],
        [0.7, "#26084e"],
        [1, "#6a22d8"],
      ],
    );
    ctx.beginPath();
    ctx.moveTo(19, 262);
    ctx.quadraticCurveTo(196, 180, 374, 254);
    ctx.quadraticCurveTo(350, 280, 300, 283);
    ctx.lineTo(95, 285);
    ctx.quadraticCurveTo(42, 281, 19, 262);
    ctx.fill();

    // O rosto: escuro em cima, aceso embaixo e nas beiradas.
    ctx.beginPath();
    ctx.moveTo(92, 250);
    ctx.lineTo(140, 394);
    ctx.lineTo(281, 351);
    ctx.lineTo(309, 250);
    ctx.closePath();
    ctx.fillStyle = gradiente(
      ctx,
      [0, 240],
      [0, 394],
      [
        [0, "#150426"],
        [0.4, "#2a0a52"],
        [1, "#5a20b4"],
      ],
    );
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "rgba(10,2,26,0.32)";
    ctx.fillRect(203, 236, 120, 170);
    luz(ctx, 108, 330, 74, VIOLETA, 0.55);
    luz(ctx, 304, 318, 62, [110, 50, 255], 0.5);
    // A luz da voz sobe pelo rosto.
    luz(ctx, 205, 400, 120, OURO, 0.55 * q.voz);
    ctx.restore();

    // O queixo é a boca: desce com a voz, e a luz aparece no vão.
    luz(ctx, 206, 392 + queixo * 0.4, 62 + queixo, OURO, 0.75 * q.voz);
    ctx.beginPath();
    ctx.moveTo(156, 421 + queixo);
    ctx.lineTo(258, 389 + queixo);
    ctx.lineTo(202, 482 + queixo);
    ctx.closePath();
    ctx.fillStyle = gradiente(
      ctx,
      [0, 390 + queixo],
      [0, 482 + queixo],
      [
        [0, "#3d1286"],
        [1, "#7a2cf0"],
      ],
    );
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(203, 406 + queixo);
    ctx.lineTo(258, 389 + queixo);
    ctx.lineTo(202, 482 + queixo);
    ctx.closePath();
    ctx.fillStyle = "rgba(16,4,40,0.35)";
    ctx.fill();

    // A frente da aba.
    ctx.fillStyle = gradiente(
      ctx,
      [19, 0],
      [374, 0],
      [
        [0, "#a33cff"],
        [0.25, "#6420d2"],
        [0.6, "#3d1394"],
        [0.88, "#6a22e6"],
        [1, "#c04bff"],
      ],
    );
    ctx.beginPath();
    ctx.moveTo(19, 262);
    ctx.quadraticCurveTo(196, 180, 374, 254);
    ctx.quadraticCurveTo(196, 212, 19, 262);
    ctx.fill();

    // O chapéu: a face escura inteira e a clara por cima, à esquerda.
    ctx.beginPath();
    ctx.moveTo(300, 24);
    ctx.quadraticCurveTo(160, 88, 91, 220);
    ctx.quadraticCurveTo(195, 178, 301, 214);
    ctx.quadraticCurveTo(246, 121, 300, 24);
    ctx.fillStyle = gradiente(
      ctx,
      [300, 24],
      [230, 214],
      [
        [0, "#5a1cae"],
        [0.5, "#2c0b62"],
        [1, "#481a92"],
      ],
    );
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(300, 24);
    ctx.quadraticCurveTo(160, 88, 91, 220);
    ctx.quadraticCurveTo(132, 204, 173, 199);
    ctx.quadraticCurveTo(200, 95, 300, 24);
    ctx.fillStyle = gradiente(
      ctx,
      [285, 40],
      [105, 215],
      [
        [0, "#6a22cc"],
        [0.45, "#4c1ab0"],
        [0.8, "#6a1fe0"],
        [1, "#a63bff"],
      ],
    );
    ctx.fill();
    // O fio de luz na borda do chapéu.
    ctx.beginPath();
    ctx.moveTo(300, 24);
    ctx.quadraticCurveTo(160, 88, 91, 220);
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(196,110,255,${(0.55 + 0.45 * energia).toFixed(3)})`;
    ctx.stroke();

    // Os olhos: abrem mais quando ouve, apertam quando pensa.
    const aberto = q.piscar * (1 + 0.22 * q.ouvir * (0.4 + q.som) - 0.38 * q.pensar + 0.1 * q.voz);
    for (const lado of [-1, 1]) {
      ctx.save();
      ctx.translate(199.5 + lado * 46, 279);
      ctx.rotate(lado * -0.44);
      luz(ctx, 0, 0, 56, [255, 140, 20], 0.5 + 0.35 * energia);
      ctx.scale(1, Math.max(0.06, aberto));
      ctx.beginPath();
      ctx.moveTo(-34, 0);
      ctx.quadraticCurveTo(0, -25, 34, 0);
      ctx.quadraticCurveTo(0, 25, -34, 0);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
      g.addColorStop(0, "#fffbe6");
      g.addColorStop(0.5, "#ffe08a");
      g.addColorStop(1, "#ff9d1c");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
    }

    // A frente do anel passa por cima, com um reflexo que corre quando há som.
    ctx.fillStyle = corDoAnel;
    trechoDoAnel(ctx, 0, Math.PI);
    ctx.fill();
    const reflexo = resto(q.t * 0.5) * Math.PI;
    for (const k of [0, 0.5]) {
      const a = resto(reflexo + k * Math.PI, Math.PI);
      const [x, y] = noAnel(a, 178, 49.5);
      ctx.save();
      trechoDoAnel(ctx, 0, Math.PI);
      ctx.clip();
      luz(ctx, x, y, 58, [214, 150, 255], (0.22 + 0.7 * energia) * Math.sin(a));
      ctx.restore();
    }
    if (!atras) esfera();
    ctx.restore();
  },
};

// ------------------------------------------------------------------------------------------------- Rede neural

interface No {
  x: number;
  y: number;
  z: number;
  /** A distância do centro, de 0 a 1 (a onda da voz passa por ela). */
  longe: number;
}
/** Os nós soltos numa nuvem com vãos, e as ligações entre os vizinhos (montados uma vez por quantidade). */
function montarRede(quantos: number): { nos: No[]; ligacoes: [number, number][] } {
  const nos: No[] = [];
  const folga = 0.95 / Math.cbrt(quantos);
  for (let i = 0; nos.length < quantos && i < quantos * 60; i++) {
    const y = 1 - 2 * sorteio(i * 3 + 1);
    const ang = VOLTA * sorteio(i * 3 + 2);
    const longe = 0.3 + 0.7 * Math.cbrt(sorteio(i * 3 + 3));
    const raio = Math.sqrt(1 - y * y);
    const [x, z] = [Math.cos(ang) * raio * longe, Math.sin(ang) * raio * longe];
    const alto = y * longe * 0.88;
    // Os vãos da nuvem, como na imagem de origem.
    if (Math.sin(x * 5.2 + 0.8) * Math.cos(alto * 4.6 - 0.5) + Math.sin(z * 4.4) * 0.6 < -0.42) continue;
    if (nos.some((n) => Math.hypot(n.x - x, n.y - alto, n.z - z) < folga)) continue;
    nos.push({ x, y: alto, z, longe });
  }
  const ligacoes: [number, number][] = [];
  const vistas = new Set<number>();
  for (const [i, a] of nos.entries()) {
    const perto = nos
      .map((b, j) => [j, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)] as const)
      .filter(([j, d]) => j !== i && d < folga * 3)
      .sort((p, s) => p[1] - s[1])
      .slice(0, 4);
    for (const [j] of perto) {
      const chave = Math.min(i, j) * 1000 + Math.max(i, j);
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      ligacoes.push([i, j]);
    }
  }
  return { nos, ligacoes };
}
const redes = new Map<number, ReturnType<typeof montarRede>>();

const REDE: RostoDeLuz = {
  precisaDeFundo: true,
  desenhar(ctx, q) {
    const quantos = Math.round(entre(34, 120, limitar((q.detalhe - 0.35) / 0.65)));
    let rede = redes.get(quantos);
    if (!rede) {
      rede = montarRede(quantos);
      redes.set(quantos, rede);
    }
    const energia = Math.max(q.som, q.voz);
    const LILAS: Cor = [170, 150, 255];
    luz(ctx, 0, 0, 0.95, [92, 60, 220], 0.16 + 0.34 * energia);
    const giro = 0.6 + q.fase * 0.45;
    const [cg, sg] = [Math.cos(giro), Math.sin(giro)];
    const inclina = 0.32 + 0.12 * Math.sin(q.t * 0.4);
    const [ci, si] = [Math.cos(inclina), Math.sin(inclina)];
    const tela = rede.nos.map((n) => {
      // A voz sai do centro em ondas que empurram os nós; ouvindo, a nuvem respira com o microfone.
      const k =
        0.86 *
        (1 +
          0.15 * q.voz * Math.sin(n.longe * 8 - q.t * 10) +
          0.09 * q.som * Math.sin(n.y * 5 + q.t * 7) +
          0.012 * Math.sin(q.t * 1.3 + n.x * 3));
      const x = n.x * cg + n.z * sg;
      const z0 = -n.x * sg + n.z * cg;
      const y = n.y * ci - z0 * si;
      const z = n.y * si + z0 * ci;
      const perto = k / (1 - 0.16 * z);
      return { x: x * perto, y: y * perto, z };
    });
    ctx.lineCap = "round";
    for (const [i, par] of rede.ligacoes.entries()) {
      const a = tela[par[0]] as (typeof tela)[number];
      const b = tela[par[1]] as (typeof tela)[number];
      const fundo = limitar(0.55 + 0.5 * ((a.z + b.z) / 2));
      ctx.strokeStyle = rgba(
        mistura([112, 88, 214], [214, 204, 255], fundo * 0.7 + 0.3 * energia),
        0.12 + 0.5 * fundo,
      );
      ctx.lineWidth = 0.007 + 0.006 * fundo;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // Pensando: os impulsos correm pelas ligações.
      const acesa = q.pensar + 0.35 * q.falar;
      if (acesa > 0.05 && sorteio(i) < 0.45) {
        const k = resto(q.t * (0.7 + sorteio(i + 50)) + sorteio(i + 9));
        luz(ctx, entre(a.x, b.x, k), entre(a.y, b.y, k), 0.055, [255, 214, 160], 0.95 * acesa);
      }
    }
    for (const n of tela) {
      const fundo = limitar(0.55 + 0.5 * n.z);
      const r = 0.012 + 0.018 * fundo;
      if (q.detalhe > 0.5) luz(ctx, n.x, n.y, r * 4.2, LILAS, 0.28 * fundo + 0.3 * energia * fundo);
      ctx.fillStyle = rgba([238, 233, 255], 0.35 + 0.65 * fundo);
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, VOLTA);
      ctx.fill();
    }
  },
};

// ------------------------------------------------------------------------------------------------- Holograma

/** A meia largura e a profundidade da cabeça em cada altura (de cima do crânio até o pescoço). */
const PERFIL: readonly (readonly [y: number, largura: number, fundo: number])[] = [
  [-0.86, 0.08, 0.06],
  [-0.81, 0.26, 0.24],
  [-0.68, 0.42, 0.42],
  [-0.46, 0.51, 0.52],
  [-0.2, 0.52, 0.55],
  [0.04, 0.5, 0.54],
  [0.24, 0.46, 0.52],
  [0.38, 0.4, 0.5],
  [0.48, 0.31, 0.47],
  [0.55, 0.21, 0.4],
  [0.59, 0.2, 0.2],
  [0.76, 0.22, 0.18],
  [0.9, 0.36, 0.22],
];
function perfil(y: number): [largura: number, fundo: number] {
  for (let i = 1; i < PERFIL.length; i++) {
    const b = PERFIL[i] as (typeof PERFIL)[number];
    if (y > b[0]) continue;
    const a = PERFIL[i - 1] as (typeof PERFIL)[number];
    const k = suave(0, 1, (y - a[0]) / (b[0] - a[0])) * 0.35 + ((y - a[0]) / (b[0] - a[0])) * 0.65;
    return [entre(a[1], b[1], k), entre(a[2], b[2], k)];
  }
  return [0.34, 0.2];
}
const sino = (v: number, largura: number) => Math.exp(-(v * v) / (2 * largura * largura));

/** O relevo do rosto: testa, sobrancelhas, órbitas, nariz, maçãs, lábios e queixo. */
function relevo(x: number, y: number): number {
  const ax = Math.abs(x);
  const nariz = suave(-0.2, 0.1, y) * (1 - suave(0.12, 0.18, y));
  return (
    0.21 * nariz * sino(x, 0.04 + 0.035 * nariz) +
    0.06 * sino(y + 0.23, 0.05) * sino(ax - 0.2, 0.12) -
    0.13 * sino(y + 0.1, 0.06) * sino(ax - 0.2, 0.085) +
    0.05 * sino(y - 0.08, 0.08) * sino(ax - 0.3, 0.09) -
    0.05 * sino(y - 0.24, 0.07) * sino(ax - 0.23, 0.07) +
    0.08 * sino(y - 0.29, 0.026) * sino(x, 0.1) +
    0.07 * sino(y - 0.38, 0.028) * sino(x, 0.085) -
    0.04 * sino(y - 0.445, 0.025) * sino(x, 0.09) +
    0.06 * sino(y - 0.51, 0.04) * sino(x, 0.09)
  );
}

interface PontoDaCabeca {
  x: number;
  y: number;
  z: number;
  /** O quanto a luz de cima à esquerda bate ali, de 0 a 1. */
  claro: number;
}
/** As fatias da cabeça, com a luz já calculada (montadas uma vez por quantidade de linhas). */
function montarCabeca(linhas: number, colunas: number): PontoDaCabeca[][] {
  const fundoEm = (x: number, y: number) => {
    const [w, d] = perfil(y);
    return d * Math.sqrt(Math.max(0, 1 - (x / w) ** 2)) + (y < 0.57 ? relevo(x, y) : 0);
  };
  const fatias: PontoDaCabeca[][] = [];
  for (let i = 0; i <= linhas; i++) {
    const y = entre(-0.84, 0.82, i / linhas);
    const [w] = perfil(y);
    const fatia: PontoDaCabeca[] = [];
    for (let j = 0; j <= colunas; j++) {
      const x = w * Math.sin(entre(-Math.PI / 2, Math.PI / 2, j / colunas));
      const h = 0.012;
      const dx = (fundoEm(x + h, y) - fundoEm(x - h, y)) / (2 * h);
      const dy = (fundoEm(x, y + h) - fundoEm(x, y - h)) / (2 * h);
      const n = Math.hypot(dx, dy, 1);
      fatia.push({ x, y, z: fundoEm(x, y), claro: limitar((0.5 * dx + 0.55 * dy + 0.67) / n) });
    }
    fatias.push(fatia);
  }
  return fatias;
}
const cabecas = new Map<number, PontoDaCabeca[][]>();
const NIVEIS_DE_LUZ = 7;

const HOLOGRAMA: RostoDeLuz = {
  precisaDeFundo: true,
  desenhar(ctx, q) {
    const CIANO: Cor = [84, 224, 255];
    const energia = Math.max(q.som, q.voz);
    const vira =
      0.26 * Math.sin(q.t * 0.55 + 0.9) * (1 - 0.5 * q.ouvir) + 0.12 * q.pensar * Math.sin(q.t * 1.7);
    const [c, s] = [Math.cos(vira), Math.sin(vira)];
    const queixo = 0.1 * q.voz;
    const projetar = (x: number, y: number, z: number): Ponto => [
      x * c + z * s,
      y + 0.06 - 0.15 * (z * c - x * s),
    ];
    // O cone de luz do projetor e a base.
    ctx.fillStyle = gradiente(
      ctx,
      [0, 0.95],
      [0, -0.6],
      [
        [0, rgba(CIANO, 0.26 + 0.16 * energia)],
        [1, rgba(CIANO, 0)],
      ],
    );
    ctx.beginPath();
    ctx.moveTo(-0.2, 0.93);
    ctx.lineTo(-0.72, -0.6);
    ctx.lineTo(0.72, -0.6);
    ctx.lineTo(0.2, 0.93);
    ctx.fill();
    for (const [r, a] of [
      [0.34, 0.9],
      [0.24, 0.5],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(0, 0.9, r * (1 + 0.12 * energia), r * 0.17, 0, 0, VOLTA);
      ctx.strokeStyle = rgba(CIANO, a);
      ctx.lineWidth = 0.014;
      ctx.stroke();
    }
    luz(ctx, 0, 0.9, 0.34, CIANO, 0.4 + 0.4 * energia);

    const linhas = Math.round(entre(24, 62, limitar((q.detalhe - 0.35) / 0.65)));
    let cabeca = cabecas.get(linhas);
    if (!cabeca) {
      cabeca = montarCabeca(linhas, Math.round(linhas * 0.72));
      cabecas.set(linhas, cabeca);
    }
    // A faixa que varre o holograma, e o tremor de vez em quando.
    const faixa = resto(q.t * (0.28 + 0.5 * q.pensar)) * 2.2 - 1.1;
    const treme = q.t > 0.2 && resto(q.t, 5.3) < 0.16;
    // Os trechos de cada nível de luz saem num traço só.
    const niveis = Array.from({ length: NIVEIS_DE_LUZ }, () => new Path2D());
    for (const fatia of cabeca) {
      const y = (fatia[0] as PontoDaCabeca).y;
      const naFaixa = Math.max(0, 1 - Math.abs(y - faixa) * 6);
      const desvio = treme && Math.abs(y - (sorteio(Math.floor(q.t)) - 0.5)) < 0.14 ? 0.07 : 0;
      let antes: Ponto | null = null;
      for (const n of fatia) {
        // A boca é um vão que abre com a voz; o queixo desce junto.
        const noQueixo = y > 0.335 && y < 0.58 ? 1 - 0.7 * suave(0.12, 0.42, Math.abs(n.x)) : 0;
        const aqui = projetar(n.x + desvio, n.y + queixo * noQueixo, n.z);
        if (antes) {
          const brilho = 0.1 + 0.62 * n.claro ** 1.5 + 0.4 * naFaixa + 0.22 * energia;
          const nivel = Math.min(NIVEIS_DE_LUZ - 1, Math.floor(limitar(brilho) * NIVEIS_DE_LUZ));
          const traco = niveis[nivel] as Path2D;
          traco.moveTo(antes[0], antes[1]);
          traco.lineTo(aqui[0], aqui[1]);
        }
        antes = aqui;
      }
    }
    ctx.lineCap = "round";
    for (const [i, traco] of niveis.entries()) {
      const k = (i + 0.5) / NIVEIS_DE_LUZ;
      ctx.strokeStyle = rgba(mistura([30, 96, 230], [196, 250, 255], k), 0.16 + 0.84 * k);
      ctx.lineWidth = 0.011 + 0.005 * k + 0.006 * (1 - q.detalhe);
      ctx.stroke(traco);
    }
    // A boca acesa por dentro.
    const [bx, by] = projetar(0, 0.335 + queixo * 0.5, 0.55);
    if (q.falar > 0.02) {
      ctx.beginPath();
      ctx.ellipse(bx, by, 0.12 * c, 0.008 + queixo * 0.5, 0, 0, VOLTA);
      ctx.fillStyle = rgba([200, 250, 255], q.falar * (0.35 + 0.6 * q.voz));
      ctx.fill();
      luz(ctx, bx, by, 0.26, CIANO, 0.75 * q.voz);
    }
    // Os olhos.
    for (const lado of [-1, 1]) {
      const [x, y] = projetar(lado * 0.2, -0.1, 0.44);
      const alto = 0.034 * q.piscar * (1 + 0.35 * q.ouvir - 0.3 * q.pensar) + 0.003;
      luz(ctx, x, y, 0.17, CIANO, 0.7 + 0.3 * energia);
      ctx.beginPath();
      ctx.ellipse(x, y, 0.075 * c, alto, lado * 0.1, 0, VOLTA);
      ctx.fillStyle = "#eafdff";
      ctx.fill();
    }
  },
};

// ------------------------------------------------------------------------------------------------- Androide

const ANDROIDE: RostoDeLuz = {
  precisaDeFundo: false,
  desenhar(ctx, q) {
    const CIANO: Cor = [64, 226, 255];
    const energia = Math.max(q.som, q.voz);
    ctx.save();
    ctx.translate(0, 0.02 + 0.012 * Math.sin(q.t * 1.6));
    luz(ctx, 0, 0, 0.98, [40, 130, 255], 0.1 + 0.25 * energia);
    // Os discos dos lados: ondas saem deles enquanto ouve.
    for (const lado of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const v = resto(q.t * 0.9 + k / 3);
        ctx.beginPath();
        ctx.arc(
          lado * 0.68,
          0.0,
          0.12 + 0.2 * v,
          lado === 1 ? -0.9 : Math.PI - 0.9,
          lado === 1 ? 0.9 : Math.PI + 0.9,
        );
        ctx.strokeStyle = rgba(CIANO, q.ouvir * (1 - v) * (0.25 + 0.75 * q.som));
        ctx.lineWidth = 0.022;
        ctx.stroke();
      }
      ctx.fillStyle = gradiente(
        ctx,
        [lado * 0.56, -0.2],
        [lado * 0.78, 0.2],
        [
          [0, "#9fb0c8"],
          [1, "#39465c"],
        ],
      );
      ctx.beginPath();
      ctx.roundRect(lado === 1 ? 0.58 : -0.75, -0.2, 0.17, 0.4, 0.07);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lado * 0.68, 0, 0.055, 0, VOLTA);
      ctx.fillStyle = rgba(CIANO, 0.55 + 0.45 * Math.max(energia, 0.5 + 0.5 * Math.sin(q.t * 2)));
      ctx.fill();
    }
    // O pescoço.
    ctx.fillStyle = "#2a3446";
    ctx.beginPath();
    ctx.roundRect(-0.2, 0.62, 0.4, 0.28, 0.06);
    ctx.fill();
    ctx.strokeStyle = "rgba(150,175,210,0.45)";
    ctx.lineWidth = 0.018;
    for (const y of [0.74, 0.8, 0.86]) {
      ctx.beginPath();
      ctx.moveTo(-0.17, y);
      ctx.lineTo(0.17, y);
      ctx.stroke();
    }
    // O capacete.
    const capacete = () => {
      ctx.beginPath();
      ctx.moveTo(0, -0.86);
      ctx.bezierCurveTo(0.42, -0.86, 0.64, -0.6, 0.64, -0.2);
      ctx.bezierCurveTo(0.64, 0.18, 0.58, 0.42, 0.38, 0.6);
      ctx.bezierCurveTo(0.24, 0.72, 0.12, 0.74, 0, 0.74);
      ctx.bezierCurveTo(-0.12, 0.74, -0.24, 0.72, -0.38, 0.6);
      ctx.bezierCurveTo(-0.58, 0.42, -0.64, 0.18, -0.64, -0.2);
      ctx.bezierCurveTo(-0.64, -0.6, -0.42, -0.86, 0, -0.86);
      ctx.closePath();
    };
    capacete();
    ctx.fillStyle = gradiente(
      ctx,
      [-0.5, -0.8],
      [0.5, 0.75],
      [
        [0, "#f4f8ff"],
        [0.35, "#c3cfe2"],
        [0.75, "#7f8fab"],
        [1, "#4b5870"],
      ],
    );
    ctx.fill();
    ctx.save();
    capacete();
    ctx.clip();
    // As linhas de encaixe das placas.
    ctx.strokeStyle = "rgba(40,52,74,0.5)";
    ctx.lineWidth = 0.014;
    ctx.beginPath();
    ctx.moveTo(-0.16, -0.9);
    ctx.quadraticCurveTo(-0.11, -0.62, -0.15, -0.44);
    ctx.moveTo(0.16, -0.9);
    ctx.quadraticCurveTo(0.11, -0.62, 0.15, -0.44);
    ctx.moveTo(-0.6, 0.36);
    ctx.lineTo(-0.3, 0.44);
    ctx.lineTo(-0.2, 0.78);
    ctx.moveTo(0.6, 0.36);
    ctx.lineTo(0.3, 0.44);
    ctx.lineTo(0.2, 0.78);
    ctx.stroke();
    ctx.restore();
    // A luz da testa.
    luz(ctx, 0, -0.63, 0.16, CIANO, 0.4 + 0.5 * Math.max(energia, q.pensar));
    ctx.fillStyle = rgba([210, 250, 255], 0.75 + 0.25 * energia);
    ctx.beginPath();
    ctx.roundRect(-0.055, -0.645, 0.11, 0.03, 0.015);
    ctx.fill();
    // O visor de vidro escuro.
    const visor = () => {
      ctx.beginPath();
      ctx.moveTo(-0.52, -0.3);
      ctx.quadraticCurveTo(0, -0.52, 0.52, -0.3);
      ctx.quadraticCurveTo(0.58, 0.04, 0.42, 0.28);
      ctx.quadraticCurveTo(0.3, 0.46, 0, 0.46);
      ctx.quadraticCurveTo(-0.3, 0.46, -0.42, 0.28);
      ctx.quadraticCurveTo(-0.58, 0.04, -0.52, -0.3);
      ctx.closePath();
    };
    visor();
    ctx.fillStyle = gradiente(
      ctx,
      [0, -0.45],
      [0, 0.46],
      [
        [0, "#0a1322"],
        [1, "#04070d"],
      ],
    );
    ctx.fill();
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = rgba(CIANO, 0.35 + 0.45 * energia);
    ctx.stroke();
    ctx.save();
    visor();
    ctx.clip();
    luz(ctx, 0, 0.3, 0.5, [30, 120, 255], 0.2 + 0.4 * q.voz);
    // Os olhos de LED; pensando, uma luz corre de um lado ao outro entre eles.
    for (const lado of [-1, 1]) {
      const alto = Math.max(0.018, 0.17 * q.piscar * (1 + 0.18 * q.ouvir - 0.55 * q.pensar));
      const x = lado * 0.225;
      luz(ctx, x, -0.09, 0.24, CIANO, 0.55 + 0.3 * energia);
      ctx.fillStyle = gradiente(
        ctx,
        [0, -0.09 - alto / 2],
        [0, -0.09 + alto / 2],
        [
          [0, "#d9fbff"],
          [1, "#38d8ff"],
        ],
      );
      ctx.beginPath();
      ctx.roundRect(x - 0.085, -0.09 - alto / 2, 0.17, alto, Math.min(0.06, alto / 2));
      ctx.fill();
    }
    if (q.pensar > 0.02) {
      const x = 0.42 * Math.sin(q.t * 4);
      ctx.fillStyle = gradiente(
        ctx,
        [x - 0.16, 0],
        [x + 0.16, 0],
        [
          [0, rgba(CIANO, 0)],
          [0.5, rgba(CIANO, 0.5 * q.pensar)],
          [1, rgba(CIANO, 0)],
        ],
      );
      ctx.fillRect(x - 0.16, -0.6, 0.32, 1.2);
    }
    // A boca é um equalizador.
    const barras = q.detalhe > 0.5 ? 11 : 7;
    for (let i = 0; i < barras; i++) {
      const k = (i / (barras - 1)) * 2 - 1;
      const danca = 0.45 + 0.55 * Math.abs(Math.sin(q.t * 11 + i * 1.9) * Math.cos(q.t * 5.3 + i));
      const alto = 0.022 + 0.2 * q.voz * (1 - 0.65 * k * k) * danca;
      ctx.fillStyle = rgba(mistura([64, 200, 255], [210, 250, 255], q.voz), 0.6 + 0.4 * q.falar);
      ctx.beginPath();
      ctx.roundRect(k * 0.2 - 0.0135, 0.24 - alto / 2, 0.027, alto, 0.011);
      ctx.fill();
    }
    // O reflexo do vidro.
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.beginPath();
    ctx.moveTo(-0.6, -0.5);
    ctx.lineTo(-0.12, -0.5);
    ctx.lineTo(-0.36, 0.5);
    ctx.lineTo(-0.6, 0.5);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  },
};

// ------------------------------------------------------------------------------------------------- Aurora

const AURORA: RostoDeLuz = {
  precisaDeFundo: false,
  desenhar(ctx, q) {
    const energia = Math.max(q.som, q.voz);
    const raio = 0.76 * (1 + 0.05 * energia + 0.012 * Math.sin(q.t * 1.8));
    luz(ctx, 0, 0, 0.99, [120, 90, 255], 0.22 + 0.4 * energia);
    ctx.save();
    // A beirada ondula com a voz.
    const beirada = new Path2D();
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * VOLTA;
      const r =
        raio * (1 + 0.026 * q.voz * Math.sin(a * 5 + q.t * 6) + 0.016 * energia * Math.sin(a * 3 - q.t * 4));
      beirada.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    beirada.closePath();
    ctx.fillStyle = "#0b0724";
    ctx.fill(beirada);
    ctx.clip(beirada);
    ctx.globalCompositeOperation = "lighter";
    const manchas: readonly (readonly [Cor, number, number, number])[] = [
      [[0, 212, 255], 0.0, 0.42, 0.72],
      [[255, 58, 170], 2.1, 0.46, 0.66],
      [[118, 70, 255], 4.2, 0.38, 0.8],
      [[40, 255, 190], 5.4, 0.52, 0.5],
    ];
    for (const [i, [cor, ang, longe, tam]] of manchas.entries()) {
      const a = ang + q.fase * (i % 2 ? -0.8 : 1);
      const d = longe * (0.8 + 0.3 * Math.sin(q.t * 0.7 + i));
      luz(ctx, Math.cos(a) * d, Math.sin(a * 1.1) * d * 0.8, tam * (1 + 0.25 * energia), cor, 0.62);
    }
    // As fitas de luz no meio: a voz em pessoa.
    const fitas = q.detalhe > 0.5 ? 5 : 3;
    for (let k = 0; k < fitas; k++) {
      const alt = 0.05 + 0.34 * q.voz + 0.16 * q.som + 0.09 * q.pensar;
      ctx.beginPath();
      for (let i = 0; i <= 44; i++) {
        const x = entre(-raio, raio, i / 44);
        const fecha = (1 - (x / raio) ** 2) ** 1.5;
        const y =
          alt * fecha * Math.sin(x * (3.4 + k * 0.9) + q.t * (2.2 + k * 0.7) + k * 1.3) +
          0.035 * fecha * Math.sin(x * 9 - q.t * 3 + k);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const cor = (
        [
          [255, 255, 255],
          [130, 236, 255],
          [255, 150, 220],
          [170, 150, 255],
          [140, 255, 220],
        ] as const
      )[k] as Cor;
      ctx.strokeStyle = rgba(cor, (k === 0 ? 0.95 : 0.55) * (0.65 + 0.35 * energia));
      ctx.lineWidth = k === 0 ? 0.022 : 0.014;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    // O vidro: escuro na borda, com o reflexo em cima.
    const borda = ctx.createRadialGradient(0, 0, raio * 0.62, 0, 0, raio * 1.04);
    borda.addColorStop(0, "rgba(8,4,30,0)");
    borda.addColorStop(1, "rgba(8,4,30,0.72)");
    ctx.fillStyle = borda;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.save();
    ctx.translate(-0.12, -raio * 0.72);
    ctx.scale(1, 0.42);
    luz(ctx, 0, 0, raio * 0.62, [255, 255, 255], 0.5);
    ctx.restore();
    ctx.restore();
    ctx.strokeStyle = rgba([190, 170, 255], 0.35 + 0.35 * energia);
    ctx.lineWidth = 0.014;
    ctx.stroke(beirada);
  },
};

// ------------------------------------------------------------------------------------------------- Anéis

const ANEIS: RostoDeLuz = {
  precisaDeFundo: true,
  desenhar(ctx, q) {
    const AMBAR: Cor = [255, 170, 60];
    const CLARO: Cor = [255, 236, 200];
    const energia = Math.max(q.som, q.voz);
    luz(ctx, 0, 0, 0.95, AMBAR, 0.12 + 0.3 * energia);
    const arco = (r: number, de: number, quanto: number, largura: number, a: number, cor: Cor = AMBAR) => {
      ctx.beginPath();
      ctx.arc(0, 0, r, de, de + quanto);
      ctx.strokeStyle = rgba(cor, a);
      ctx.lineWidth = largura;
      ctx.stroke();
    };
    ctx.lineCap = "butt";
    const g = q.fase;
    // Fora: a régua de marcas.
    const marcas = q.detalhe > 0.5 ? 72 : 36;
    for (let i = 0; i < marcas; i++) {
      const a = (i / marcas) * VOLTA + g * 0.12;
      const forte = i % 6 === 0;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      ctx.beginPath();
      ctx.moveTo(c * (forte ? 0.86 : 0.895), s * (forte ? 0.86 : 0.895));
      ctx.lineTo(c * 0.94, s * 0.94);
      ctx.strokeStyle = rgba(AMBAR, forte ? 0.9 : 0.45);
      ctx.lineWidth = forte ? 0.016 : 0.01;
      ctx.stroke();
    }
    // Os arcos que giram, cada um num sentido.
    for (let k = 0; k < 3; k++) arco(0.79, -g * 0.7 + (k * VOLTA) / 3, 1.35, 0.055, 0.8);
    arco(0.725, 0, VOLTA, 0.008, 0.4);
    for (let k = 0; k < 2; k++) arco(0.665, g * 1.1 + k * Math.PI, 0.9, 0.022, 0.95, CLARO);
    // Pensando: um ponteiro de radar varre o painel.
    if (q.pensar > 0.02) {
      for (let k = 0; k < 22; k++)
        arco(0.62, q.t * 4 - k * 0.06, 0.062, 0.2, 0.42 * q.pensar * (1 - k / 22) ** 1.6, CLARO);
    }
    // O espectro da voz em volta do núcleo.
    const barras = q.detalhe > 0.5 ? 56 : 28;
    for (let i = 0; i < barras; i++) {
      const a = (i / barras) * VOLTA - Math.PI / 2;
      const lado = Math.min(i, barras - i);
      const danca = Math.abs(Math.sin(lado * 0.9 + q.t * 7) * Math.cos(lado * 0.37 - q.t * 4.1));
      const alto = 0.03 + 0.02 * Math.sin(q.t * 2 + lado * 0.5) ** 2 + 0.24 * energia * (0.25 + 0.75 * danca);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      ctx.beginPath();
      ctx.moveTo(c * 0.355, s * 0.355);
      ctx.lineTo(c * (0.355 + alto), s * (0.355 + alto));
      ctx.strokeStyle = rgba(mistura(AMBAR, CLARO, danca * energia), 0.85);
      ctx.lineWidth = (VOLTA * 0.355) / barras / 1.9;
      ctx.stroke();
    }
    // O núcleo.
    const nucleo = 0.2 * (1 + 0.28 * energia + 0.04 * Math.sin(q.t * 2.6));
    luz(ctx, 0, 0, nucleo * 2.1, AMBAR, 0.8);
    const cor = ctx.createRadialGradient(0, 0, 0, 0, 0, nucleo);
    cor.addColorStop(0, "#fffaf0");
    cor.addColorStop(0.55, "#ffd894");
    cor.addColorStop(1, "#ff9a2a");
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.arc(0, 0, nucleo, 0, VOLTA);
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * VOLTA - g * 0.5;
      ctx.lineTo(Math.cos(a) * 0.29, Math.sin(a) * 0.29);
    }
    ctx.strokeStyle = rgba(CLARO, 0.7);
    ctx.lineWidth = 0.014;
    ctx.stroke();
  },
};

// ------------------------------------------------------------------------------------------------- Circuito

/** As trilhas: saem do chip, dobram em 45 graus e terminam numa ilha. */
const TRILHAS: Ponto[][] = (() => {
  const saida: Ponto[][] = [];
  for (let lado = 0; lado < 4; lado++) {
    const [c, s] = [Math.round(Math.cos((lado * Math.PI) / 2)), Math.round(Math.sin((lado * Math.PI) / 2))];
    const gira = (x: number, y: number): Ponto => [x * c - y * s, x * s + y * c];
    for (let i = -2; i <= 2; i++) {
      const y = i * 0.145;
      const abre = Math.sign(i) * (Math.abs(i) === 2 ? 0.2 : 0.09);
      const reto = 0.5 + (Math.abs(i) === 2 ? 0 : Math.abs(i) === 1 ? 0.1 : 0.04);
      const fim = i === 0 ? 0.9 : Math.abs(i) === 1 ? 0.84 : 0.74;
      const pontos: Ponto[] = [gira(0.4, y), gira(reto, y)];
      if (i !== 0) pontos.push(gira(reto + Math.abs(abre), y + abre));
      pontos.push(gira(fim, y + abre));
      saida.push(pontos);
    }
  }
  return saida;
})();
/** O ponto a `k` (0 a 1) do caminho. */
function aoLongo(p: readonly Ponto[], k: number): Ponto {
  let total = 0;
  for (let i = 1; i < p.length; i++)
    total += Math.hypot(
      (p[i] as Ponto)[0] - (p[i - 1] as Ponto)[0],
      (p[i] as Ponto)[1] - (p[i - 1] as Ponto)[1],
    );
  let falta = total * limitar(k);
  for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1] as Ponto, p[i] as Ponto];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (falta <= d) return [entre(a[0], b[0], falta / (d || 1)), entre(a[1], b[1], falta / (d || 1))];
    falta -= d;
  }
  return p[p.length - 1] as Ponto;
}

const CIRCUITO: RostoDeLuz = {
  precisaDeFundo: true,
  desenhar(ctx, q) {
    const VERDE: Cor = [46, 255, 170];
    const CLARO: Cor = [214, 255, 238];
    const energia = Math.max(q.som, q.voz);
    luz(ctx, 0, 0, 0.95, VERDE, 0.1 + 0.26 * energia);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const [i, trilha] of TRILHAS.entries()) {
      ctx.beginPath();
      for (const [j, [x, y]] of trilha.entries()) {
        if (j === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(VERDE, 0.38 + 0.3 * energia);
      ctx.lineWidth = 0.018;
      ctx.stroke();
      const [fx, fy] = trilha[trilha.length - 1] as Ponto;
      ctx.beginPath();
      ctx.arc(fx, fy, 0.03, 0, VOLTA);
      ctx.strokeStyle = rgba(VERDE, 0.85);
      ctx.lineWidth = 0.015;
      ctx.stroke();
      // Os impulsos: entram quando ouve, saem quando fala, correm depressa quando pensa.
      const ritmo = 0.32 + 0.5 * q.falar + 0.9 * q.pensar + 0.35 * q.ouvir;
      const anda = resto(q.t * ritmo + sorteio(i));
      const k = q.ouvir > 0.5 ? 1 - anda : anda;
      const [x, y] = aoLongo(trilha, k);
      const forca = 0.5 + 0.5 * Math.max(energia, q.pensar);
      luz(ctx, x, y, 0.09, VERDE, 0.9 * forca);
      ctx.beginPath();
      ctx.arc(x, y, 0.018, 0, VOLTA);
      ctx.fillStyle = rgba(CLARO, forca);
      ctx.fill();
    }
    // O chip, com o rosto na tela dele.
    ctx.beginPath();
    ctx.roundRect(-0.4, -0.4, 0.8, 0.8, 0.09);
    ctx.fillStyle = gradiente(
      ctx,
      [-0.4, -0.4],
      [0.4, 0.4],
      [
        [0, "#12352d"],
        [1, "#061813"],
      ],
    );
    ctx.fill();
    ctx.strokeStyle = rgba(VERDE, 0.85);
    ctx.lineWidth = 0.02;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(-0.32, -0.32, 0.64, 0.64, 0.05);
    ctx.strokeStyle = rgba(VERDE, 0.28);
    ctx.lineWidth = 0.012;
    ctx.stroke();
    luz(ctx, 0, 0, 0.4, VERDE, 0.16 + 0.35 * energia);
    const alto = Math.max(0.02, 0.13 * q.piscar * (1 + 0.25 * q.ouvir - 0.45 * q.pensar));
    for (const lado of [-1, 1]) {
      const x = lado * 0.145 + 0.03 * q.pensar * Math.sin(q.t * 3);
      luz(ctx, x, -0.09, 0.14, VERDE, 0.6);
      ctx.fillStyle = rgba(CLARO, 1);
      ctx.beginPath();
      ctx.roundRect(x - 0.045, -0.09 - alto / 2, 0.09, alto, 0.016);
      ctx.fill();
    }
    // A boca é a onda do osciloscópio.
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) {
      const x = entre(-0.22, 0.22, i / 32);
      const fecha = 1 - (x / 0.22) ** 2;
      const y =
        0.15 + fecha * (0.012 + 0.11 * q.voz) * Math.sin(x * 42 - q.t * 16) * (q.falar > 0.02 ? 1 : 0.3);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(CLARO, 0.95);
    ctx.lineWidth = 0.022;
    ctx.stroke();
  },
};

// ------------------------------------------------------------------------------------------------- Galáxia

const GALAXIA: RostoDeLuz = {
  precisaDeFundo: true,
  desenhar(ctx, q) {
    const energia = Math.max(q.som, q.voz);
    const quantas = Math.round(entre(110, 520, limitar((q.detalhe - 0.35) / 0.65)));
    luz(ctx, 0, 0, 0.95, [120, 70, 255], 0.16 + 0.26 * energia);
    ctx.save();
    ctx.rotate(-0.32);
    ctx.save();
    ctx.scale(1, 0.56);
    luz(ctx, 0, 0, 0.8, [255, 90, 190], 0.2 + 0.2 * energia);
    ctx.restore();
    const cores: readonly Cor[] = [
      [255, 226, 176],
      [255, 128, 206],
      [160, 130, 255],
      [110, 190, 255],
    ];
    const grupos: number[][] = [[], [], [], []];
    for (let i = 0; i < quantas; i++) {
      const longe = 0.08 + 0.86 * sorteio(i) ** 0.72;
      const braco = i % 3;
      const espalha = (sorteio(i + 700) - 0.5) * (0.5 + 0.5 * longe);
      const a = braco * (VOLTA / 3) + longe * 4.4 + espalha - q.fase * (0.95 - 0.55 * longe);
      // A voz manda uma onda do centro para fora; ouvindo, ela vem de fora para o centro.
      const onda =
        q.voz * Math.max(0, Math.sin(longe * 9 - q.t * 9)) +
        q.som * Math.max(0, Math.sin(longe * 9 + q.t * 8));
      const r = Math.min(0.96, longe * (1 + 0.1 * onda));
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.56 + (sorteio(i + 90) - 0.5) * 0.09 * (1 - longe) - 0.07 * onda;
      const cor = Math.min(3, Math.floor(longe * 3.4 + sorteio(i + 33) * 0.9));
      const tam = (0.007 + 0.013 * sorteio(i + 11) ** 2) * (1 + 0.9 * onda) * (q.detalhe > 0.5 ? 1 : 1.8);
      (grupos[cor] as number[]).push(x, y, tam);
    }
    for (const [g, pontos] of grupos.entries()) {
      ctx.fillStyle = rgba(cores[g] as Cor, 0.92);
      ctx.beginPath();
      for (let i = 0; i < pontos.length; i += 3)
        disco(ctx, pontos[i] as number, pontos[i + 1] as number, pontos[i + 2] as number);
      ctx.fill();
    }
    // Pensando: um cometa dá voltas.
    if (q.pensar > 0.02) {
      for (let k = 0; k < 12; k++) {
        const a = q.t * 3.4 - k * 0.09;
        luz(
          ctx,
          Math.cos(a) * 0.7,
          Math.sin(a) * 0.4,
          0.1 - k * 0.006,
          [220, 236, 255],
          0.8 * q.pensar * (1 - k / 12),
        );
      }
    }
    ctx.restore();
    const nucleo = 0.17 * (1 + 0.6 * energia + 0.05 * Math.sin(q.t * 2.2));
    luz(ctx, 0, 0, nucleo * 2.4, [255, 190, 120], 0.75);
    luz(ctx, 0, 0, nucleo, [255, 252, 240], 1);
  },
};

export const ROSTOS_DE_LUZ: Record<Personagem, RostoDeLuz> = {
  mago_neon: MAGO_NEON,
  rede: REDE,
  holograma: HOLOGRAMA,
  androide: ANDROIDE,
  aurora: AURORA,
  aneis: ANEIS,
  circuito: CIRCUITO,
  galaxia: GALAXIA,
};

/** O tema é claro quando a cor de cima da tinta é branca (a publicação encurta #ffffff para #fff). */
function temaEhClaro(css: CSSStyleDeclaration): boolean {
  return /^(#fff|#ffffff|white)$/i.test(css.getPropertyValue("--on-ink").trim());
}

/** Leva `de` até `ate` aos poucos, do mesmo jeito com 15 ou 60 quadros por segundo. */
const aproximar = (de: number, ate: number, dt: number, tempo: number) =>
  ate + (de - ate) * Math.exp(-dt / tempo);

/** O motor dos rostos de luz: a passagem suave entre os estados, a piscada, o volume e o disco do tema claro. */
export class DesenhoDeLuz {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly rosto: RostoDeLuz;
  private readonly lado: number;
  private readonly detalhe: number;
  private antes: number | null = null;
  private fase = 0;
  private ouvir = 0;
  private pensar = 0;
  private falar = 0;
  private som = 0;
  private voz = 0;

  /** `leve`: aparelho fraco, com menos linhas e pontos. */
  constructor(canvas: HTMLCanvasElement, tamanho: number, rosto: RostoDeLuz, leve = false) {
    this.canvas = canvas;
    this.rosto = rosto;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.lado = tamanho * dpr;
    canvas.width = this.lado;
    canvas.height = this.lado;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas sem contexto 2D");
    this.ctx = ctx;
    this.detalhe = limitar(tamanho / 110) * 0.65 * (leve ? 0.6 : 1) + 0.35;
  }

  desenhar(tempoMs: number, estado: EstadoDoMago, semMovimento: boolean, nivel: number | null = null): void {
    const { ctx, lado } = this;
    const t = semMovimento ? 0 : tempoMs / 1000;
    const dt = this.antes === null ? 0 : Math.min(0.12, Math.max(0, t - this.antes));
    this.antes = t;
    const st = semMovimento ? "parado" : estado;
    // Sem o volume de verdade (o ícone do cabeçalho), um movimento de fala inventado.
    const fingido = 0.25 + 0.75 * Math.abs(Math.sin(t * 9) * Math.sin(t * 3.3));
    const volume = nivel === null ? fingido : Math.min(1, nivel);
    this.ouvir = aproximar(this.ouvir, st === "ouvindo" ? 1 : 0, dt, 0.16);
    this.pensar = aproximar(this.pensar, st === "pensando" ? 1 : 0, dt, 0.2);
    this.falar = aproximar(this.falar, st === "falando" ? 1 : 0, dt, 0.12);
    this.som = aproximar(this.som, st === "ouvindo" ? volume : 0, dt, 0.07);
    this.voz = aproximar(this.voz, st === "falando" ? volume : 0, dt, 0.045);
    this.fase += dt * (0.45 + 0.35 * this.ouvir + 3.6 * this.pensar + 0.9 * this.falar);

    const css = getComputedStyle(this.canvas);
    const claro = temaEhClaro(css);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lado, lado);
    ctx.setTransform(lado / 2, 0, 0, lado / 2, lado / 2, lado / 2);
    if (claro && this.rosto.precisaDeFundo) {
      const g = ctx.createRadialGradient(0, -0.2, 0.1, 0, 0, 1);
      g.addColorStop(0, "#1b1830");
      g.addColorStop(1, "#0a0912");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 0.995, 0, VOLTA);
      ctx.fill();
      ctx.scale(0.9, 0.9);
    }
    this.rosto.desenhar(ctx, {
      t,
      fase: this.fase,
      ouvir: this.ouvir,
      pensar: this.pensar,
      falar: this.falar,
      som: this.som,
      voz: this.voz,
      piscar: !semMovimento && t % 4.6 > 4.46 ? 0.1 : 1,
      detalhe: this.detalhe,
    });
  }
}
