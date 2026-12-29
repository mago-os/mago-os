/**
 * Os rostos de pontos da galeria (M12-18, decisão 0136): o mago e mais 11 personagens no mesmo estilo.
 * Cada um é uma função de sombra no quadrado de -1 a 1 (y para baixo), com as mesmas marcas do mago:
 * 1 órbita, 2 olho (brilha na cor secundária), 3 pelo ou cabelo (brilha ao falar), 4 bigode, 5 boca.
 * Tudo roda no aparelho, sem IA nem servidor. As figuras de pessoa são estilizadas, sem imitar ninguém.
 */
import type { Personagem as NomeDoPersonagem } from "@mago-os/contratos";
import {
  type CoresDoPersonagem,
  elipse,
  limitar,
  MAGO,
  type Parametros,
  type Personagem,
  suave,
} from "./desenho-do-mago";
import type { NomeDoRostoDeLuz } from "./rostos-de-luz";

type Sombra = [brilho: number, marca: number];

/** O brilho de uma cabeça redonda iluminada de cima à esquerda (negativo: fora dela). */
function esfera(x: number, y: number, cx: number, cy: number, rx: number, ry: number, base = 0.12): number {
  const u = (x - cx) / rx;
  const v = (y - cy) / ry;
  const r = u * u + v * v;
  if (r > 1) return -1;
  const nz = Math.sqrt(1 - r);
  const luz = -0.42 * u - 0.5 * v + 0.76 * nz;
  return (base + 0.62 * limitar(luz)) * (0.75 + 0.25 * suave(1, 0.85, Math.sqrt(r)));
}

/** Um olho que pisca: devolve true se o ponto é do olho. */
function olho(x: number, y: number, cx: number, cy: number, rx: number, ry: number, p: Parametros): boolean {
  return elipse(x, y, cx, cy, rx, ry * p.piscar + 0.004) <= 1;
}

/** A boca que abre com a fala. */
function boca(x: number, y: number, cy: number, rx: number, p: Parametros, base = 0.01): boolean {
  return elipse(x, y, 0, cy, rx, base + p.boca) <= 1;
}

/** Olhos e boca de um rosto simples, sobre o brilho que já está no ponto. */
function feicoes(
  x: number,
  y: number,
  p: Parametros,
  s: Sombra,
  o: { dx: number; y: number; rx: number; ry: number; bocaY: number; bocaRx: number; orbita?: boolean },
): Sombra {
  let [b, marca] = s;
  for (const lado of [-1, 1]) {
    if (o.orbita && elipse(x, y, lado * o.dx, o.y, o.rx * 1.7, o.ry * 1.9) <= 1) {
      b = Math.min(b, 0.16);
      marca = 1;
    }
    if (olho(x, y, lado * o.dx, o.y, o.rx, o.ry, p)) {
      b = 1;
      marca = 2;
    }
  }
  if (boca(x, y, o.bocaY, o.bocaRx, p)) {
    b = 0.04;
    marca = 5;
  }
  return [b, marca];
}

/** O mesmo personagem maior (k > 1) ou menor, para todos ocuparem o quadro por igual. */
function escalar(base: Personagem, k: number): Personagem {
  return {
    ...base,
    sombra: (x, y, p) => base.sombra(x / k, y / k, p),
    muda: (x, y) => base.muda(x / k, y / k),
    boca: { x: base.boca.x * k, y: base.boca.y * k },
  };
}

const zona = (cx: number, cy: number, rx: number, ry: number) => (x: number, y: number) =>
  Math.abs(x - cx) < rx && Math.abs(y - cy) < ry;
const ou =
  (...fs: ((x: number, y: number) => boolean)[]) =>
  (x: number, y: number) =>
    fs.some((f) => f(x, y));

const ROBO: Personagem = {
  boca: { x: 0, y: 0.24 },
  muda: ou(zona(0, -0.06, 0.34, 0.1), zona(0, 0.24, 0.3, 0.12), zona(0, -0.74, 0.08, 0.08)),
  sombra(x, y, p) {
    let b = 0;
    let marca = 0;
    // cabeça: um quadrado de cantos redondos
    const q = (Math.abs(x) / 0.52) ** 6 + (Math.abs(y) / 0.46) ** 6;
    if (q <= 1) b = (0.22 + 0.48 * limitar(0.7 - 0.45 * x - 0.5 * y)) * (0.8 + 0.2 * suave(1, 0.8, q));
    // orelhas e antena
    if (Math.abs(Math.abs(x) - 0.58) < 0.06 && Math.abs(y) < 0.14) b = Math.max(b, 0.5);
    if (Math.abs(x) < 0.02 && y > -0.72 && y < -0.46) b = Math.max(b, 0.7);
    if (elipse(x, y, 0, -0.76, 0.06, 0.06) <= 1) {
      b = 0.6 + 0.4 * p.piscar;
      marca = 2;
    }
    // olhos quadrados
    for (const lado of [-1, 1]) {
      if (Math.abs(x - lado * 0.2) < 0.1 && Math.abs(y + 0.06) < 0.07) {
        b = Math.min(b, 0.12);
        marca = 1;
      }
      if (Math.abs(x - lado * 0.2) < 0.07 && Math.abs(y + 0.06) < 0.05 * p.piscar + 0.004) {
        b = 1;
        marca = 2;
      }
    }
    // boca em grade
    if (Math.abs(x) < 0.24 && Math.abs(y - 0.24) < 0.03 + p.boca * 0.9) {
      b = Math.sin((x + 0.24) * 45) > 0.2 ? 0.55 : 0.04;
      marca = 5;
    }
    return [b, marca];
  },
};

const CORUJA: Personagem = {
  boca: { x: 0, y: 0.2 },
  muda: ou(zona(0, -0.08, 0.36, 0.16), zona(0, 0.2, 0.08, 0.12)),
  sombra(x, y, p) {
    let b = esfera(x, y, 0, 0.08, 0.6, 0.72);
    let marca = 0;
    // tufos das orelhas
    for (const lado of [-1, 1]) {
      if (y > -0.9 && y < -0.5) {
        const t = (y + 0.9) / 0.4;
        if (Math.abs(x - lado * (0.42 - 0.06 * t)) < 0.03 + 0.11 * t) b = Math.max(b, 0.35 + 0.25 * t);
      }
    }
    if (b < 0) return [0, 0];
    // penas do peito
    if (y > 0.32) {
      const pena = Math.sin(x * 22 + Math.abs(y) * 9) * Math.sin(y * 26);
      if (pena > 0.55) b *= 0.55;
      marca = 3;
    }
    // os discos do rosto
    for (const lado of [-1, 1]) {
      const d = elipse(x, y, lado * 0.22, -0.08, 0.21, 0.21);
      if (d <= 1) {
        b = 0.82 - 0.25 * d;
        marca = 0;
      }
    }
    const s = feicoes(x, y, p, [b, marca], {
      dx: 0.22,
      y: -0.08,
      rx: 0.08,
      ry: 0.08,
      bocaY: 0.2,
      bocaRx: 0.035,
    });
    // o bico
    if (Math.abs(x) / 0.06 + Math.abs(y - 0.1) / 0.1 <= 1 && s[1] !== 5) return [0.95, 0];
    return s;
  },
};

const GATO: Personagem = {
  boca: { x: 0, y: 0.23 },
  muda: ou(zona(0, -0.02, 0.33, 0.09), zona(0, 0.23, 0.1, 0.1)),
  sombra(x, y, p) {
    let b = esfera(x, y, 0, 0.05, 0.55, 0.48);
    let marca = 0;
    // orelhas em triângulo
    for (const lado of [-1, 1]) {
      if (y > -0.78 && y < -0.22) {
        const t = (y + 0.78) / 0.56;
        const meio = lado * (0.42 - 0.08 * t);
        const largura = 0.2 * t;
        if (Math.abs(x - meio) < largura) {
          const dentro = Math.abs(x - meio) < largura * 0.5 && t > 0.3;
          b = Math.max(b, dentro ? 0.75 : 0.4);
        }
      }
    }
    if (b < 0) b = 0;
    // bigodes
    for (const lado of [-1, 1])
      for (const k of [0, 1, 2]) {
        const ax = Math.abs(x);
        if (ax > 0.2 && ax < 0.72 && Math.sign(x) === lado) {
          const linha = 0.1 + k * 0.06 + (k - 1) * 0.12 * (ax - 0.2);
          if (Math.abs(y - linha) < 0.009) {
            b = Math.max(b, 0.85);
            marca = 3;
          }
        }
      }
    // olhos amendoados com a pupila em fenda
    let s = feicoes(x, y, p, [b, marca], { dx: 0.2, y: -0.02, rx: 0.1, ry: 0.06, bocaY: 0.23, bocaRx: 0.06 });
    if (s[1] === 2 && Math.abs(Math.abs(x) - 0.2) < 0.014) s = [0.35, 2];
    // o nariz
    if (Math.abs(x) / 0.045 + Math.abs(y - 0.13) / 0.03 <= 1) return [0.95, 0];
    return s;
  },
};

const CACHORRO: Personagem = {
  boca: { x: 0, y: 0.32 },
  muda: ou(zona(0, -0.1, 0.28, 0.1), zona(0, 0.32, 0.12, 0.1)),
  sombra(x, y, p) {
    let b = esfera(x, y, 0, 0, 0.45, 0.52);
    let marca = 0;
    // orelhas caídas
    for (const lado of [-1, 1]) {
      const d = elipse(x, y, lado * 0.47, 0.06, 0.15, 0.36);
      if (d <= 1) {
        b = Math.max(b, 0.22 + 0.16 * Math.sin(y * 30) ** 2);
        marca = 3;
      }
    }
    if (b < 0) return [0, 0];
    // focinho claro e o nariz
    if (elipse(x, y, 0, 0.24, 0.25, 0.19) <= 1) b = Math.max(b, 0.72);
    if (elipse(x, y, 0, 0.14, 0.08, 0.05) <= 1) return [0.97, 0];
    return feicoes(x, y, p, [b, marca], {
      dx: 0.17,
      y: -0.1,
      rx: 0.065,
      ry: 0.065,
      bocaY: 0.32,
      bocaRx: 0.09,
      orbita: true,
    });
  },
};

const LEAO: Personagem = {
  boca: { x: 0, y: 0.28 },
  muda: ou(zona(0, -0.05, 0.26, 0.09), zona(0, 0.28, 0.1, 0.1)),
  sombra(x, y, p) {
    let b = 0;
    let marca = 0;
    // a juba: um anel de fios em volta do rosto
    const r = Math.hypot(x / 0.86, (y - 0.04) / 0.9);
    if (r <= 1 && r > 0.42) {
      const ang = Math.atan2(y, x);
      const fio = 0.5 + 0.5 * Math.sin(ang * 18 + r * 6);
      b = (0.28 + 0.38 * fio) * suave(1, 0.88, r);
      marca = 3;
    }
    const rosto = esfera(x, y, 0, 0.06, 0.42, 0.45);
    if (rosto >= 0) {
      b = rosto;
      marca = 0;
    }
    for (const lado of [-1, 1]) if (elipse(x, y, lado * 0.32, -0.33, 0.09, 0.08) <= 1) b = Math.max(b, 0.55);
    if (Math.abs(x) / 0.06 + Math.abs(y - 0.16) / 0.05 <= 1) return [0.92, 0];
    return feicoes(x, y, p, [b, marca], {
      dx: 0.16,
      y: -0.05,
      rx: 0.07,
      ry: 0.05,
      bocaY: 0.28,
      bocaRx: 0.08,
    });
  },
};

const SENHOR: Personagem = {
  boca: { x: 0, y: 0.3 },
  muda: ou(zona(0, -0.06, 0.26, 0.08), zona(0, 0.3, 0.1, 0.1)),
  sombra(x, y, p) {
    let b = esfera(x, y, 0, 0, 0.42, 0.52);
    let marca = 0;
    // orelhas e o cabelo branco só dos lados
    for (const lado of [-1, 1]) if (elipse(x, y, lado * 0.44, -0.02, 0.07, 0.12) <= 1) b = Math.max(b, 0.45);
    if (b < 0) return [0, 0];
    if (Math.abs(x) > 0.3 && y > -0.42 && y < 0.02) {
      b = Math.max(b, 0.75 + 0.2 * Math.sin(y * 40));
      marca = 3;
    }
    // rugas da testa e sobrancelhas grossas
    if (y > -0.4 && y < -0.24 && Math.abs(x) < 0.22 && Math.abs(Math.sin(y * 60)) < 0.12) b *= 0.6;
    for (const lado of [-1, 1])
      if (Math.abs(x - lado * 0.16) < 0.1 && Math.abs(y + 0.16) < 0.025) {
        b = 0.9;
        marca = 4;
      }
    // óculos
    for (const lado of [-1, 1]) {
      const d = elipse(x, y, lado * 0.16, -0.06, 0.12, 0.09);
      if (d <= 1.12 && d >= 0.82) b = 0.85;
    }
    // bigode
    for (const lado of [-1, 1])
      if (elipse(x, y, lado * 0.08, 0.22, 0.11, 0.035) <= 1) {
        b = 0.82;
        marca = 4;
      }
    return feicoes(x, y, p, [b, marca], {
      dx: 0.16,
      y: -0.06,
      rx: 0.05,
      ry: 0.035,
      bocaY: 0.3,
      bocaRx: 0.07,
    });
  },
};

const MULHER: Personagem = {
  boca: { x: 0, y: 0.28 },
  muda: ou(zona(0, -0.02, 0.26, 0.08), zona(0, 0.28, 0.1, 0.1)),
  sombra(x, y, p) {
    let b = 0;
    let marca = 0;
    // cabelo longo, de cima até os ombros
    const cabelo = elipse(x, y, 0, 0.08, 0.6, 0.86);
    if (cabelo <= 1 && y > -0.78) {
      const fio = 0.5 + 0.5 * Math.sin(x * 38 + y * 5);
      b = (0.3 + 0.32 * fio) * suave(1, 0.85, cabelo);
      marca = 3;
    }
    const rosto = esfera(x, y, 0, 0.04, 0.36, 0.46);
    // a franja cobre o alto da testa
    if (rosto >= 0 && y > -0.24 + 0.08 * Math.abs(Math.sin(x * 9))) {
      b = rosto;
      marca = 0;
    }
    // pescoço
    if (Math.abs(x) < 0.11 && y > 0.45 && y < 0.72) {
      b = Math.max(b, 0.45);
      marca = 0;
    }
    // os lábios em volta da boca
    if (elipse(x, y, 0, 0.28, 0.09, 0.03 + p.boca) <= 1) b = Math.max(b, 0.5);
    const s = feicoes(x, y, p, [b, marca], {
      dx: 0.15,
      y: -0.02,
      rx: 0.065,
      ry: 0.04,
      bocaY: 0.28,
      bocaRx: 0.06,
    });
    // cílios
    for (const lado of [-1, 1])
      if (Math.abs(x - lado * 0.15) < 0.08 && Math.abs(y + 0.07 - 0.01 * p.piscar) < 0.012) return [0.95, 4];
    return s;
  },
};

const HOMEM: Personagem = {
  boca: { x: 0, y: 0.3 },
  muda: ou(zona(0, -0.05, 0.26, 0.08), zona(0, 0.3, 0.1, 0.1)),
  sombra(x, y, p) {
    let b = 0;
    let marca = 0;
    // ombros e gola
    if (y > 0.62 && elipse(x, y, 0, 1.08, 0.86, 0.5) <= 1) b = 0.32 + 0.2 * limitar(0.5 - x);
    if (Math.abs(x) < 0.12 && y > 0.45 && y < 0.7) b = Math.max(b, 0.48);
    const rosto = esfera(x, y, 0, 0.04, 0.4, 0.5);
    for (const lado of [-1, 1]) if (elipse(x, y, lado * 0.42, 0.0, 0.06, 0.11) <= 1) b = Math.max(b, 0.45);
    if (rosto >= 0) b = rosto;
    // cabelo curto em cima
    const topo = elipse(x, y, 0, -0.12, 0.45, 0.48);
    if (topo <= 1 && y < -0.24 + 0.05 * Math.sin(x * 12)) {
      b = 0.3 + 0.3 * (0.5 + 0.5 * Math.sin(x * 50 + y * 20));
      marca = 3;
    }
    if (b <= 0) return [0, 0];
    for (const lado of [-1, 1])
      if (Math.abs(x - lado * 0.16) < 0.09 && Math.abs(y + 0.14) < 0.02) {
        b = 0.88;
        marca = 4;
      }
    // o nariz
    if (Math.abs(x + 0.01) < 0.015 && y > -0.02 && y < 0.16) b = Math.max(b, 0.88);
    return feicoes(x, y, p, [b, marca], { dx: 0.16, y: -0.05, rx: 0.06, ry: 0.04, bocaY: 0.3, bocaRx: 0.08 });
  },
};

const ALIENIGENA: Personagem = {
  boca: { x: 0, y: 0.42 },
  muda: ou(zona(0, -0.05, 0.42, 0.14), zona(0, 0.42, 0.08, 0.08)),
  sombra(x, y, p) {
    if (y < -0.78 || y > 0.62) return [0, 0];
    // cabeça de ovo virado: larga em cima, queixo fino
    const t = (y + 0.78) / 1.4;
    // o alto da cabeça é redondo
    const topo = y < -0.26 ? Math.sqrt(1 - ((y + 0.26) / 0.525) ** 2) : 1;
    const largura = (0.58 * (1 - t ** 2.2) + 0.12 * Math.sqrt(1 - t) + 0.02) * topo;
    const u = x / largura;
    if (Math.abs(u) > 1) return [0, 0];
    const curva = Math.sqrt(Math.max(0, 1 - u * u));
    let b = (0.16 + 0.55 * limitar(-0.42 * u - 0.4 * (t - 0.4) + 0.7 * curva)) * suave(1, 0.86, Math.abs(u));
    let marca = 0;
    // olhos grandes e puxados
    for (const lado of [-1, 1]) {
      const ang = lado * 0.5;
      const dx = x - lado * 0.22;
      const dy = y + 0.05;
      const rx = dx * Math.cos(ang) + dy * Math.sin(ang);
      const ry = -dx * Math.sin(ang) + dy * Math.cos(ang);
      const a = (rx / 0.17) ** 2 + (ry / (0.08 * p.piscar + 0.006)) ** 2;
      if (a <= 1) {
        b = 1;
        marca = 2;
      }
    }
    if (boca(x, y, 0.42, 0.045, p, 0.004)) {
      b = 0.04;
      marca = 5;
    }
    return [b, marca];
  },
};

const ESFERA: Personagem = {
  animado: true,
  boca: { x: 0, y: 0 },
  muda: (x, y) => Math.abs(x) < 0.95 && Math.abs(y) < 0.7,
  sombra(x, y, p) {
    let b = esfera(x, y, 0, 0, 0.6, 0.6, 0.18);
    let marca = 0;
    // anel inclinado em volta, com um brilho que gira
    const ay = y - x * 0.25;
    const anel = Math.hypot(x / 0.86, ay / 0.2);
    if (Math.abs(anel - 1) < 0.08 && (b < 0 || ay > 0)) {
      const ang = Math.atan2(ay / 0.2, x / 0.86);
      b = Math.max(b, 0.35 + 0.55 * Math.max(0, Math.cos(ang - p.t * 1.5)));
      marca = 3;
    }
    if (b < 0) return [0, 0];
    // o núcleo brilha e cresce com a fala
    const nucleo = 0.16 + p.boca * 2.6 + 0.02 * Math.sin(p.t * 2.4);
    if (Math.hypot(x, y) < nucleo) {
      b = 1;
      marca = 2;
    }
    return [b, marca];
  },
};

const ONDA: Personagem = {
  animado: true,
  boca: { x: 0, y: 0 },
  muda: (x, y) => Math.abs(x) < 0.84 && Math.abs(y) < 0.72,
  sombra(x, y, p) {
    if (Math.abs(x) > 0.82) return [0, 0];
    // 15 barras que respiram; a fala aumenta a altura
    const i = Math.round((x + 0.8) / 0.114);
    const cx = -0.8 + i * 0.114;
    if (Math.abs(x - cx) > 0.034) return [0, 0];
    const envelope = 1 - (cx / 0.9) ** 2;
    const altura = Math.min(
      0.7,
      (0.08 + (0.18 + p.boca * 7) * Math.abs(Math.sin(p.t * 3 + i * 0.7))) * envelope + 0.03,
    );
    if (Math.abs(y) > altura) return [0, 0];
    const meio = i === 7;
    return [meio ? 1 : 0.85 - 0.4 * (Math.abs(y) / altura), meio ? 2 : 3];
  },
};

/** O mesmo personagem com cor (decisão 0148): de cima à esquerda, de baixo à direita e a dos olhos. */
const comCor = (
  base: Personagem,
  de: CoresDoPersonagem["de"],
  ate: CoresDoPersonagem["ate"],
  olhos: CoresDoPersonagem["olhos"],
): Personagem => ({ ...base, cores: { de, ate, olhos } });

/** Os de pontos. Os futuristas têm motor próprio (`rostos-de-luz.ts`). */
export const GALERIA: Record<Exclude<NomeDoPersonagem, NomeDoRostoDeLuz>, Personagem> = {
  mago: comCor(MAGO, [167, 139, 250], [103, 232, 249], [255, 190, 70]),
  robo: comCor(escalar(ROBO, 1.15), [125, 211, 252], [96, 130, 250], [80, 255, 214]),
  coruja: comCor(CORUJA, [252, 211, 140], [244, 114, 100], [255, 214, 64]),
  gato: comCor(GATO, [253, 186, 116], [244, 114, 182], [132, 255, 140]),
  cachorro: comCor(escalar(CACHORRO, 1.3), [253, 210, 150], [214, 140, 90], [110, 200, 255]),
  leao: comCor(LEAO, [253, 224, 71], [249, 115, 22], [120, 255, 200]),
  senhor: comCor(escalar(SENHOR, 1.4), [226, 232, 240], [129, 160, 220], [94, 214, 255]),
  mulher: comCor(MULHER, [249, 168, 212], [167, 120, 250], [94, 234, 255]),
  homem: comCor(HOMEM, [147, 197, 253], [45, 200, 190], [255, 205, 90]),
  alienigena: comCor(ALIENIGENA, [190, 242, 100], [34, 211, 160], [232, 121, 249]),
  esfera: comCor(ESFERA, [103, 232, 249], [192, 100, 250], [150, 236, 255]),
  onda: comCor(ONDA, [244, 114, 182], [96, 165, 250], [255, 214, 102]),
};
