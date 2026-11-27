import { DEFAULT_RULES_CONFIG, type RulesConfig } from "../config/rules-config";
import { dayDiff } from "../domain/dates";
import { fnv1a } from "../domain/hash";
import type {
  Exception, FounderAction, ImpactKind, ParsedDataset, Paise, Rate, ReconId, ReconcileResult, ReconcileStats, RecordStatus, Severity, SourceKind,
} from "../domain/types";
import { actionFor } from "./actions";
import { collect, reconAggregator, reconGst, reconVendor, emptyFacts, type Collected } from "./recon";
import { REGISTRY, type Rule, type RuleHit } from "./rules/registry";
import type { Facts } from "./facts";

const WEIGHT: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
const CASH_KINDS = new Set<ImpactKind>(["recoverable", "itc_at_risk", "cash_at_risk"]);

export function buildException(rule: Rule, hit: RuleHit, cfg: RulesConfig): Exception {
  const impactKind = hit.impactKind ?? rule.impactKind;
  let severity = hit.severity ?? rule.severity;
  if (hit.defaultStatus !== "expected" && hit.amount >= cfg.criticalThresholdPaise && (impactKind === "recoverable" || impactKind === "cash_at_risk")) severity = "critical";
  const ageDays = Math.max(0, dayDiff(hit.date, cfg.asOf));
  const priority = Math.round((hit.amount / 100) * WEIGHT[severity] * (1 + Math.min(ageDays, 60) / 30));
  const allIds = hit.recordIds.flatMap((r) => r.ids).sort();
  const id = `ex_${fnv1a(`${hit.type}|${allIds.join(",")}|${JSON.stringify(hit.keys)}`)}`;
  const sources = Array.from(new Set(hit.recordIds.map((r) => r.side)));
  return {
    id, type: hit.type, ruleId: rule.id, recon: rule.recon, title: hit.title, explanation: hit.explanation, severity, impactKind, amount: hit.amount, outletId: hit.outletId,
    primarySource: hit.primarySource, sources: sources as SourceKind[], counterparty: hit.counterparty, date: hit.date, ageDays, priority, defaultStatus: hit.defaultStatus ?? "open", keys: hit.keys,
    recordIds: hit.recordIds, matchResultId: hit.matchResultId, relatedExceptionIds: [], evidence: hit.evidence, recommendedAction: actionFor(hit.type, hit.vars, cfg.gstr3bDue), lowConfidenceSource: !!hit.lowConfidence,
  };
}

function rate(items: { status: RecordStatus; value: Paise }[]): Rate {
  const total = items.length;
  const matched = items.filter((i) => i.status === "matched").length;
  const mismatched = items.filter((i) => i.status === "mismatched").length;
  return {
    total, matched, mismatched, unmatched: total - matched - mismatched, matchRate: total ? matched / total : 0,
    valueTotalPaise: items.reduce((a, i) => a + i.value, 0), valueMatchedPaise: items.filter((i) => i.status === "matched").reduce((a, i) => a + i.value, 0),
  };
}

function computeStats(f: Facts, c: Collected): ReconcileStats {
  type Item = { source: SourceKind; outlet: string; status: RecordStatus; value: Paise };
  const items: Item[] = [];
  let excluded = 0;
  const push = (source: SourceKind, id: string, outlet: string, value: Paise) => {
    const s = f.status.get(id);
    if (!s) { excluded++; return; }
    items.push({ source, outlet, status: s.status, value });
  };
  for (const e of c.entries) push("tally", e.id, e.outletId ?? "COMPANY", e.amount);
  for (const s of c.statements) for (const l of s.lines) if (l.docType !== "opening" && l.docType !== "other") push("vendor", l.id, l.shipTo ?? "COMPANY", l.debit || l.credit);
  for (const o of c.orders) push(o.platform, o.id, o.outletId, Math.abs(o.netPayout));
  for (const b of c.bank) push("bank", b.id, b.outletId ?? "COMPANY", b.deposit || b.withdrawal);
  for (const g of c.gst2b) push("gstr2b", g.id, "COMPANY", g.total);
  const bySource: ReconcileStats["bySource"] = {};
  const byOutlet: ReconcileStats["byOutlet"] = {};
  for (const src of ["tally", "vendor", "swiggy", "zomato", "bank", "gstr2b"] as SourceKind[]) {
    const mine = items.filter((i) => i.source === src);
    if (mine.length) bySource[src] = rate(mine);
    for (const o of ["KOR", "IND", "COMPANY"]) {
      const sub = mine.filter((i) => i.outlet === o);
      if (sub.length) (byOutlet[o] ??= {})[src] = rate(sub);
    }
  }
  const byRecon = {} as Record<ReconId, Rate>;
  for (const r of ["vendor", "aggregator", "gst"] as ReconId[]) byRecon[r] = rate(f.results.filter((m) => m.recon === r).map((m) => ({ status: m.status, value: 0 })));
  return { bySource, byOutlet, byRecon, excluded };
}

const family = (t: Exception["type"]): string =>
  t.startsWith("AGG_") ? "dispute" : t.startsWith("VENDOR_") || t === "BOOKS_INVOICE_MISSING_IN_VENDOR" ? "vendor" : t.startsWith("GST_") ? "gst" : "books";
const FAMILY_TITLE: Record<string, (c: string) => string> = {
  dispute: (c) => `Raise payout disputes with ${c}`, vendor: (c) => `Settle vendor differences with ${c}`, gst: (c) => `Fix GST / ITC items for ${c}`, books: () => "Correct Tally entries against the bank",
};

function topActions(exs: Exception[]): FounderAction[] {
  const live = exs.filter((e) => e.defaultStatus === "open" && e.severity !== "info" && !(e.amount === 0 && e.severity === "low"));
  const groups = new Map<string, Exception[]>();
  for (const e of live) {
    const fam = family(e.type);
    const key = fam === "books" ? "books" : `${fam}|${e.counterparty}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(e);
  }
  const out: FounderAction[] = [];
  groups.forEach((es, key) => {
    es.sort((a, b) => b.priority - a.priority);
    const fam = key.split("|")[0];
    const counter = fam === "books" ? "Company" : es[0].counterparty;
    const drafts = es.map((e) => e.recommendedAction.draftMessage).filter(Boolean) as string[];
    out.push({
      id: `act_${fnv1a(key)}`, title: FAMILY_TITLE[fam](counter), counterparty: counter, outletId: es[0].outletId, amount: es.reduce((a, e) => a + e.amount, 0), count: es.length, priority: es[0].priority,
      owner: es[0].recommendedAction.owner, dueHint: es.find((e) => e.recommendedAction.dueHint)?.recommendedAction.dueHint, draftMessage: drafts.length ? drafts.join("\n\n---\n\n") : undefined,
      exceptionIds: es.map((e) => e.id), severity: es[0].severity,
    });
  });
  return out.sort((a, b) => b.priority - a.priority).slice(0, 7);
}

export function summarise(exs: Exception[]) {
  const live = exs.filter((e) => e.defaultStatus === "open");
  const byImpactKind: Record<string, Paise> = {};
  const countsBySeverity: Record<string, number> = {};
  for (const e of live) {
    byImpactKind[e.impactKind] = (byImpactKind[e.impactKind] ?? 0) + e.amount;
    countsBySeverity[e.severity] = (countsBySeverity[e.severity] ?? 0) + 1;
  }
  return {
    cashAtRiskPaise: live.filter((e) => CASH_KINDS.has(e.impactKind)).reduce((a, e) => a + e.amount, 0),
    byImpactKind, countsBySeverity,
    inTransitPaise: exs.filter((e) => e.type === "AGG_PAYOUT_IN_TRANSIT").reduce((a, e) => a + e.amount, 0),
    topActions: topActions(exs),
  };
}

export function runReconciliation(datasets: ParsedDataset[], cfgIn: Partial<RulesConfig> = {}): ReconcileResult {
  const t0 = Date.now();
  const cfg: RulesConfig = { ...DEFAULT_RULES_CONFIG, ...cfgIn };
  const c = collect(datasets);
  const f = emptyFacts(cfg);
  f.warnings.push(...c.warnings);
  reconVendor(f, c);
  reconAggregator(f, c);
  reconGst(f, c);

  const exceptions: Exception[] = [];
  for (const rule of REGISTRY) {
    if (rule.id === "R-T01") continue;
    for (const hit of rule.check(f)) exceptions.push(buildException(rule, hit, cfg));
  }
  // link related exceptions across reconciliations (same vendor+document, or same settlement cycle/UTR)
  const byDoc = new Map<string, Exception[]>();
  for (const e of exceptions) {
    const doc = e.keys.docNoNorm || e.keys.invoiceNoNorm;
    if (!doc) continue;
    (byDoc.get(doc) ?? byDoc.set(doc, []).get(doc)!).push(e);
  }
  byDoc.forEach((es) => { if (es.length > 1) es.forEach((e) => (e.relatedExceptionIds = es.filter((x) => x.id !== e.id).map((x) => x.id))); });
  const byCycle = new Map<string, Exception[]>();
  for (const e of exceptions) { const k = e.keys.cycleId; if (k) (byCycle.get(k) ?? byCycle.set(k, []).get(k)!).push(e); }
  byCycle.forEach((es) => { if (es.length > 1) es.forEach((e) => (e.relatedExceptionIds = Array.from(new Set([...e.relatedExceptionIds, ...es.filter((x) => x.id !== e.id).map((x) => x.id)])))); });

  exceptions.sort((a, b) => b.priority - a.priority || b.amount - a.amount || a.id.localeCompare(b.id));
  const recordStatus: ReconcileResult["recordStatus"] = {};
  f.status.forEach((v, k) => (recordStatus[k] = { status: v.status, matchResultId: v.resultId, note: v.note }));
  const runId = `run_${fnv1a(exceptions.map((e) => e.id).join("|") + datasets.length)}`;
  return {
    runId, ranAt: new Date().toISOString(), durationMs: Date.now() - t0, results: f.results, recordStatus, exceptions, stats: computeStats(f, c), founder: summarise(exceptions), cycles: f.cycles, warnings: f.warnings,
  };
}
