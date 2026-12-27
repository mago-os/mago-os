/**
 * O volume de verdade da conversa falada, para o rosto animado (M12-18, decisão 0136).
 * Na voz em tempo real, mede o microfone (entrada) e o áudio que toca (saída). A voz do aparelho (com o pulso por
 * palavra) saiu na decisão 0141.
 */
const estado = { entrada: 0, saida: 0, medindo: 0 };

/** O nível de 0 a 1 para o rosto: o áudio medido. */
export function nivelDaVoz(estadoDoRosto: string): number {
  if (estadoDoRosto === "falando") return estado.saida;
  if (estadoDoRosto === "ouvindo") return estado.entrada;
  return 0;
}

/** Mede o volume de um som; devolve como parar. */
export function medirVolume(ctx: AudioContext, no: AudioNode, lado: "entrada" | "saida"): () => void {
  const analisador = ctx.createAnalyser();
  analisador.fftSize = 512;
  no.connect(analisador);
  const amostras = new Float32Array(analisador.fftSize);
  estado.medindo += 1;
  const relogio = window.setInterval(() => {
    analisador.getFloatTimeDomainData(amostras);
    let soma = 0;
    for (const v of amostras) soma += v * v;
    const rms = Math.sqrt(soma / amostras.length);
    // Sobe na hora e desce devagar, para a boca não tremer.
    const alvo = Math.min(1, rms * 5);
    estado[lado] = alvo > estado[lado] ? alvo : estado[lado] * 0.8 + alvo * 0.2;
  }, 33);
  return () => {
    window.clearInterval(relogio);
    estado.medindo -= 1;
    estado[lado] = 0;
    try {
      no.disconnect(analisador);
    } catch {
      // Já desligado.
    }
  };
}

/** Mede o volume de um fluxo de áudio (o microfone ou a voz que chega); devolve como parar. */
export function medirFluxo(fluxo: MediaStream, lado: "entrada" | "saida"): () => void {
  const ctx = new AudioContext();
  const fonte = ctx.createMediaStreamSource(fluxo);
  const parar = medirVolume(ctx, fonte, lado);
  return () => {
    parar();
    void ctx.close();
  };
}
