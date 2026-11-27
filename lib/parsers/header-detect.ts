import type { Cell, Rows } from "./sheet";

export type ColSpec = Record<string, string[]>;
export interface HeaderHit { row: number; map: Record<string, number>; hits: number }

export const normLabel = (c: Cell | undefined): string =>
  String(c ?? "")
    .toLowerCase()
    .replace(/₹/g, "")
    .replace(/[^a-z0-9%()/.# ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Finds the header row by maximising synonym hits; returns a field -> column index map. */
export function detectHeader(rows: Rows, spec: ColSpec, opts: { minHits?: number; maxScan?: number; required?: string[] } = {}): HeaderHit | null {
  const minHits = opts.minHits ?? 3;
  let best: HeaderHit | null = null;
  const limit = Math.min(rows.length, opts.maxScan ?? 60);
  for (let i = 0; i < limit; i++) {
    const labels = rows[i].map(normLabel);
    const map: Record<string, number> = {};
    for (const [field, syns] of Object.entries(spec)) {
      const idx = labels.findIndex((l, ci) => l !== "" && syns.includes(l) && !Object.values(map).includes(ci));
      if (idx >= 0) map[field] = idx;
    }
    const hits = Object.keys(map).length;
    if (opts.required && !opts.required.every((f) => f in map)) continue;
    if (hits >= minHits && (!best || hits > best.hits)) best = { row: i, map, hits };
  }
  return best;
}
