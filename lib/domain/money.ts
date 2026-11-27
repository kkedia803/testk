import type { Paise } from "./types";

/** Parse many Indian-style money formats into integer paise. Returns 0 for blanks/dashes. */
export function parseAmount(input: unknown): Paise {
  if (input === null || input === undefined) return 0;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : 0;
  let s = String(input).trim();
  if (!s || s === "-" || s === "–" || s === "—") return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (/\bCr\b\.?$/i.test(s)) {
    s = s.replace(/\s*Cr\.?$/i, "");
  } else if (/\bDr\b\.?$/i.test(s)) {
    s = s.replace(/\s*Dr\.?$/i, "");
  }
  s = s.replace(/₹|Rs\.?|INR/gi, "").replace(/,/g, "").replace(/\s+/g, "");
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  const p = Math.round(n * 100);
  return neg ? -p : p;
}

/** Sign for Dr/Cr suffixed balances: returns +1 for Dr, -1 for Cr, 0 when absent. */
export function drCrSign(input: unknown): 1 | -1 | 0 {
  if (typeof input !== "string") return 0;
  if (/\bDr\b\.?\s*$/i.test(input.trim())) return 1;
  if (/\bCr\b\.?\s*$/i.test(input.trim())) return -1;
  return 0;
}

export const toRupees = (p: Paise): number => p / 100;
export const absP = (p: Paise): Paise => Math.abs(p);
export const sumP = (xs: Paise[]): Paise => xs.reduce((a, b) => a + b, 0);
/** half-up rounding of paise * ratio */
export const mulBps = (p: Paise, bps: number): Paise => Math.round((p * bps) / 10000);
