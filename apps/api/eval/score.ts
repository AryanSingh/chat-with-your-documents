const flat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/(?<=\d)[,\s](?=\d{2,3}\b)/g, '').replace(/[–—‑]/g, '-').replace(/\s+/g, ' ');

/** The wanted words or number, whole: 200 is not found in 1,200, nor 2.5 in 2.55. */
export function has(answer: string, wanted: string): boolean {
  const escaped = flat(wanted).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\d.]|\\p{L})${escaped}(?![\\d]|\\.\\d|\\p{L})`, 'u').test(flat(answer));
}

/** Also accepts the wanted number given more precisely: 517.0 for 517, or 1.0350 for 1.03. */
export function states(answer: string, wanted: string): boolean {
  if (has(answer, wanted)) return true;
  const key = flat(wanted);
  if (!/^\d+(\.\d+)?$/.test(key)) return false;
  const decimals = (n: string) => n.split('.')[1]?.length ?? 0;
  const half = 0.5 * 10 ** -decimals(key) + 1e-9;
  return (flat(answer).match(/(?<![\d.])\d+\.\d+/g) ?? []).some((n) => decimals(n) > decimals(key) && Math.abs(Number(n) - Number(key)) <= half);
}
