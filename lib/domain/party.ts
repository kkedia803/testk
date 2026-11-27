import { distance } from "fastest-levenshtein";

const STOP = new Set(["pvt", "private", "ltd", "limited", "llp", "and", "co", "the", "m/s", "ms", "inc", "corp"]);
const EXPAND: Record<string, string> = { pdts: "products", prod: "products", prods: "products", agro: "agro", svcs: "services" };

export function normParty(name: string | null | undefined): string {
  if (!name) return "";
  const s = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9/ ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => EXPAND[t] ?? t)
    .filter((t) => !STOP.has(t));
  return s.join(" ").trim();
}

export function partySimilarity(a: string, b: string): number {
  const na = normParty(a);
  const nb = normParty(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = new Set(na.split(" "));
  const tb = new Set(nb.split(" "));
  let inter = 0;
  ta.forEach((t) => tb.has(t) && inter++);
  const jacc = inter / (ta.size + tb.size - inter);
  const lev = 1 - distance(na, nb) / Math.max(na.length, nb.length);
  return Math.max(jacc, lev);
}

export function samePartyName(a: string, b: string, threshold = 0.8): boolean {
  return partySimilarity(a, b) >= threshold;
}
