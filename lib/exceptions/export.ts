import Papa from "papaparse";
import type { Exception, ExceptionState } from "../domain/types";

export function exceptionsToCsv(exs: Exception[], states: Record<string, ExceptionState>): string {
  const rows = exs.map((e) => ({
    id: e.id, type: e.type, outlet: e.outletId, source: e.primarySource, counterparty: e.counterparty, date: e.date, amount_inr: (e.amount / 100).toFixed(2), severity: e.severity,
    status: states[e.id]?.status ?? e.defaultStatus, priority: e.priority, recommended_action: e.recommendedAction.summary, comments: states[e.id]?.comments.length ?? 0,
  }));
  return Papa.unparse(rows, { newline: "\n" }) + "\n";
}
