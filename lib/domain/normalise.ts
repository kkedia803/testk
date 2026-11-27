import { distance } from "fastest-levenshtein";

const isFySeg = (a: string, b?: string): number => {
  // returns number of segments consumed if (a,b) is a financial-year marker, else 0
  if (/^FY\d{2}$/.test(a)) return 1;
  if (/^\d{4}$/.test(a)) {
    const x = Number(a.slice(0, 2));
    const y = Number(a.slice(2));
    if (y === (x + 1) % 100 && x >= 15 && x <= 40) return 1; // 2526
    if (/^20\d{2}$/.test(a) && b && /^\d{2}$/.test(b) && Number(b) === (Number(a.slice(2)) + 1) % 100) return 2;
  }
  if (/^\d{6}$/.test(a) && Number(a.slice(0, 4)) >= 2015 && Number(a.slice(4)) === (Number(a.slice(2, 4)) + 1) % 100) return 1; // 202526
  if (/^\d{2}$/.test(a) && b && /^\d{2}$/.test(b) && Number(b) === (Number(a) + 1) % 100 && Number(a) >= 15 && Number(a) <= 40) return 2;
  return 0;
};

/** Normalised invoice number: FFA/2526/0412, FFA/25-26/412, FFA-25-26-0412 -> FFA412 */
export function normInvoiceNo(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = String(raw).toUpperCase().trim();
  s = s.replace(/^(INVOICE|INV|BILL|NO)\s*[#:.\-/\s]+/, "").replace(/^#\s*/, "");
  const segs = s.split(/[^A-Z0-9]+/).filter(Boolean);
  const fyIdx = new Set<number>();
  for (let i = 0; i < segs.length; i++) {
    const n = isFySeg(segs[i], segs[i + 1]);
    if (n) {
      for (let k = 0; k < n; k++) fyIdx.add(i + k);
      i += n - 1;
    }
  }
  const nonFyNumeric = segs.some((g, i) => !fyIdx.has(i) && /^\d+$/.test(g));
  const kept = segs.filter((_, i) => !(nonFyNumeric && fyIdx.has(i)));
  return kept
    .map((g) => (/^\d+$/.test(g) ? g.replace(/^0+(?=\d)/, "") : g))
    .join("");
}

/** longest digit run, leading zeros stripped: SR-778 & SRT/0778/25-26 -> 778 */
export function numericCore(s: string | null | undefined): string {
  if (!s) return "";
  const runs = String(s).match(/\d+/g) ?? [];
  // ignore FY-like runs when other runs exist
  const filtered = runs.filter((r) => !isFySeg(r));
  const pool = filtered.length ? filtered : runs;
  if (!pool.length) return "";
  const longest = pool.reduce((a, b) => (b.length > a.length ? b : a));
  return longest.replace(/^0+(?=\d)/, "");
}

export function invoiceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const m = Math.max(a.length, b.length);
  return 1 - distance(a, b) / m;
}

/** stable fingerprint for bill refs used by the GST recon: GSTIN + norm */
export const billKey = (gstin: string, ref: string) => `${gstin}|${normInvoiceNo(ref)}`;

/** Detects a two-digit transposition between two rupee amounts (e.g. 12480 vs 12840). */
export function isDigitTransposition(a: number, b: number): boolean {
  if (a === b) return false;
  const sa = String(Math.abs(Math.round(a)));
  const sb = String(Math.abs(Math.round(b)));
  if (sa.length !== sb.length) return false;
  const diffs: number[] = [];
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) diffs.push(i);
  if (diffs.length !== 2) return false;
  const [i, j] = diffs;
  return sa[i] === sb[j] && sa[j] === sb[i];
}
