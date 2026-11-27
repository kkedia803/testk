import type { MatchResult } from "../domain/types";

export interface PassDef<L, R> {
  name: string;
  method: MatchResult["method"];
  score: number;
  /** Optional blocking key to avoid comparing across unrelated groups. */
  block?: (x: L | R, side: "L" | "R") => string;
  /** Returns a cost (lower is better) when the pair is acceptable, else null. */
  test: (l: L, r: R) => number | null;
}

export interface Pair<L, R> { l: L; r: R; method: MatchResult["method"]; score: number; pass: string }

/** Deterministic greedy multi-pass matcher: earlier passes win; within a pass the lowest cost wins, then id order. */
export function runPasses<L extends { id: string }, R extends { id: string }>(left: L[], right: R[], passes: PassDef<L, R>[]): { pairs: Pair<L, R>[]; leftOrphans: L[]; rightOrphans: R[] } {
  const Ls = new Set(left);
  const Rs = new Set(right);
  const pairs: Pair<L, R>[] = [];
  for (const pass of passes) {
    const byBlock = new Map<string, R[]>();
    for (const r of Rs) {
      const k = pass.block ? pass.block(r, "R") : "";
      (byBlock.get(k) ?? byBlock.set(k, []).get(k)!).push(r);
    }
    const cands: { l: L; r: R; cost: number }[] = [];
    for (const l of Ls) {
      const k = pass.block ? pass.block(l, "L") : "";
      for (const r of byBlock.get(k) ?? []) {
        const cost = pass.test(l, r);
        if (cost !== null) cands.push({ l, r, cost });
      }
    }
    cands.sort((a, b) => a.cost - b.cost || a.l.id.localeCompare(b.l.id) || a.r.id.localeCompare(b.r.id));
    for (const c of cands) {
      if (Ls.has(c.l) && Rs.has(c.r)) {
        pairs.push({ l: c.l, r: c.r, method: pass.method, score: pass.score, pass: pass.name });
        Ls.delete(c.l);
        Rs.delete(c.r);
      }
    }
  }
  return { pairs, leftOrphans: left.filter((x) => Ls.has(x)), rightOrphans: right.filter((x) => Rs.has(x)) };
}

export function blocked<L, R>(passes: PassDef<L, R>[], block: PassDef<L, R>["block"]): PassDef<L, R>[] {
  return passes.map((p) => ({ ...p, block }));
}
