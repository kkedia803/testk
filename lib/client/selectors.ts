"use client";
import { useMemo } from "react";
import { useStore } from "./store";
import type { Exception, ExceptionStatus, ImpactKind, OutletKey } from "../domain/types";

const CASH = new Set<ImpactKind>(["recoverable", "itc_at_risk", "cash_at_risk"]);

export const statusOf = (e: Exception, states: Record<string, { status: ExceptionStatus }>): ExceptionStatus => states[e.id]?.status ?? e.defaultStatus;
export const isLive = (s: ExceptionStatus) => s === "open" || s === "in_review" || s === "escalated";

export function useExceptions(filterOutlet?: OutletKey | "ALL") {
  const recon = useStore((s) => s.recon);
  const states = useStore((s) => s.exceptionStates);
  const outlet = useStore((s) => s.outletFilter);
  const o = filterOutlet ?? outlet;
  return useMemo(() => {
    const all = recon?.exceptions ?? [];
    const list = o === "ALL" ? all : all.filter((e) => e.outletId === o);
    const live = list.filter((e) => isLive(statusOf(e, states)));
    const cash = live.filter((e) => CASH.has(e.impactKind));
    return {
      all: list, live, states,
      cashAtRisk: cash.reduce((a, e) => a + e.amount, 0),
      byKind: live.reduce<Record<string, number>>((m, e) => ((m[e.impactKind] = (m[e.impactKind] ?? 0) + e.amount), m), {}),
      bySeverity: live.reduce<Record<string, number>>((m, e) => ((m[e.severity] = (m[e.severity] ?? 0) + 1), m), {}),
      inTransit: list.filter((e) => e.type === "AGG_PAYOUT_IN_TRANSIT").reduce((a, e) => a + e.amount, 0),
    };
  }, [recon, states, o]);
}
