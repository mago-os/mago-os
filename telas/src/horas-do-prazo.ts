/** Os prazos do atendimento (M11-02) em horas, como a pessoa escreve e lê. */

/** "1h30", "4h", "45 min". */
export function textoDosMinutos(m: number | null): string {
  if (m === null) return "sem prazo";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const resto = m % 60;
  return resto ? `${h}h${String(resto).padStart(2, "0")}` : `${h}h`;
}

/** As horas escritas ("4", "1,5", "1h30") em minutos; vazio é sem prazo; inválido é undefined. */
export function minutosDoTexto(t: string): number | null | undefined {
  const s = t.trim().toLowerCase().replace(",", ".");
  if (!s) return null;
  const hm = /^(\d{1,3})h(\d{1,2})?$/.exec(s);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0) || undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > 720) return undefined;
  return Math.round(n * 60);
}
