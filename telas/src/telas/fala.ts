/**
 * Fala de verdade tem ao menos uma letra ou um número. A ElevenLabs transcreve o silêncio como "..." (teste 4.20 do
 * M12, 28/12/2026): isso não é fala, não vai ao coordenador e não segura a conversa aberta.
 */
export function eFala(t: string): boolean {
  return /[\p{L}\p{N}]/u.test(t);
}
