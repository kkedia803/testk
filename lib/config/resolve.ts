import { PLATFORMS, VENDORS, OUTLETS } from "./entity";
import { partySimilarity } from "../domain/party";
import type { OutletId, Platform } from "../domain/types";

export interface ResolvedParty { key: string | null; kind: "vendor" | "platform" | "other"; platform?: Platform; outletId?: OutletId | null }

export function detectOutletFromText(s: string | null | undefined): OutletId | null {
  if (!s) return null;
  const t = s.toLowerCase();
  for (const o of OUTLETS) if (t.includes(o.short.toLowerCase())) return o.id;
  return null;
}

/** Resolves a Tally ledger / statement name (+ optional GSTIN) to a configured vendor or platform ledger. */
export function resolveParty(name: string, gstin?: string | null): ResolvedParty {
  const n = (name ?? "").trim();
  const low = n.toLowerCase();
  if (low.startsWith("swiggy")) return { key: "swiggy", kind: "platform", platform: "swiggy", outletId: detectOutletFromText(n) };
  if (low.startsWith("zomato")) return { key: "zomato", kind: "platform", platform: "zomato", outletId: detectOutletFromText(n) };
  if (gstin) {
    const byG = VENDORS.find((v) => v.gstin === gstin);
    if (byG) return { key: byG.key, kind: "vendor" };
  }
  let best: { key: string; s: number } | null = null;
  for (const v of VENDORS) {
    for (const cand of [v.name, v.tallyLedger, ...v.aliases]) {
      const s = partySimilarity(n, cand);
      if (!best || s > best.s) best = { key: v.key, s };
    }
  }
  if (best && best.s >= 0.8) return { key: best.key, kind: "vendor" };
  return { key: null, kind: "other" };
}

export const platformFromText = (s: string): Platform | null => (/BUNDL|SWIGGY|SWG/i.test(s) ? "swiggy" : /ZOMATO|ZOM\b/i.test(s) ? "zomato" : null);
export function outletFromPlatformId(s: string): OutletId | null {
  for (const o of OUTLETS) if (s.includes(o.swiggyRestId) || s.includes(o.zomatoResId)) return o.id;
  return null;
}
export { PLATFORMS };
