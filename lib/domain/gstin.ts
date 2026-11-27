const CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function gstinCheckDigit(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const val = CHARSET.indexOf(first14[i]);
    const prod = val * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36];
}

export function makeGstin(first14: string): string {
  return first14 + gstinCheckDigit(first14);
}

export function isValidGstin(g: string | null | undefined): boolean {
  if (!g) return false;
  const s = g.trim().toUpperCase();
  if (!GSTIN_RE.test(s)) return false;
  return gstinCheckDigit(s.slice(0, 14)) === s[14];
}
