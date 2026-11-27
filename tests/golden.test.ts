import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ingestBytes } from "@/lib/parsers";
import { runReconciliation } from "@/lib/engine/run";
import manifest from "@/lib/config/manifest.json";
import type { ParsedDataset, ReconcileResult } from "@/lib/domain/types";

const DIR = path.resolve(__dirname, "../public/samples");
let datasets: ParsedDataset[] = [];
let result: ReconcileResult;
const load = async (names: string[]) => Promise.all(names.map(async (n) => (await ingestBytes({ bytes: fs.readFileSync(path.join(DIR, n)), name: n, fileId: n })).dataset));

beforeAll(async () => {
  datasets = await load(manifest.files.filter((f) => f.autoLoad).map((f) => f.name));
  result = runReconciliation(datasets);
});

describe("golden: synthetic October 2026 dataset", () => {
  it("parses every auto-load sample", () => {
    expect(datasets).toHaveLength(manifest.files.filter((f) => f.autoLoad).length);
    const orders = datasets.flatMap((d) => (d.kind === "swiggy_payout" || d.kind === "zomato_payout" ? d.orders : []));
    expect(orders.length).toBe(Object.values(manifest.counts.orders).reduce((a: number, b) => a + (b as number), 0));
  });

  it("finds every planted exception by type + keys with the expected impact", () => {
    for (const p of manifest.expectedExceptions) {
      const hit = result.exceptions.find((e) => e.type === p.type && Object.entries(p.keys).every(([k, v]) => e.keys[k] === v));
      expect(hit, `missing ${p.plantId} ${p.type}`).toBeTruthy();
      expect(Math.abs(hit!.amount - p.impactPaise), `${p.plantId} impact`).toBeLessThanOrEqual(100);
      expect(hit!.severity, `${p.plantId} severity`).toBe(p.severity);
      expect(hit!.outletId, `${p.plantId} outlet`).toBe(p.outletId);
    }
  });

  it("raises no other exceptions (negative controls stay quiet)", () => {
    expect(result.exceptions).toHaveLength(manifest.expectedExceptions.length);
  });

  it("matches the manifest's cash-at-risk headline", () => {
    expect(Math.abs(result.founder.cashAtRiskPaise - manifest.totals.cashAtRiskPaise)).toBeLessThanOrEqual(100);
  });

  it("marks month-end payouts as expected timing items", () => {
    const transit = result.exceptions.filter((e) => e.type === "AGG_PAYOUT_IN_TRANSIT");
    expect(transit).toHaveLength(4);
    expect(transit.every((e) => e.defaultStatus === "expected")).toBe(true);
  });

  it("gives every exception a recommended action and links related ones", () => {
    for (const e of result.exceptions) expect(e.recommendedAction.summary.length).toBeGreaterThan(10);
    const v2 = result.exceptions.find((e) => e.keys.docNoNorm === "CS1187" && e.type === "VENDOR_INVOICE_MISSING_IN_BOOKS")!;
    expect(v2.relatedExceptionIds.length).toBeGreaterThan(0);
  });

  it("labels every parsed record matched / mismatched / unmatched (FR-14)", () => {
    const ids = datasets.flatMap((d) => d.kind === "bank_statement" ? d.txns.map((t) => t.id) : d.kind === "gstr2b" ? d.invoices.map((i) => i.id) : []);
    for (const id of ids) expect(result.recordStatus[id], id).toBeTruthy();
    expect(result.stats.bySource.swiggy!.total).toBeGreaterThan(1000);
  });

  it("reports match rates per source and outlet (FR-15, FR-22)", () => {
    expect(result.stats.bySource.bank!.matchRate).toBeGreaterThan(0.9);
    expect(result.stats.byOutlet.KOR.swiggy).toBeTruthy();
    expect(result.stats.byOutlet.IND.zomato).toBeTruthy();
  });

  it("founder actions are prioritised", () => {
    const a = result.founder.topActions;
    expect(a.length).toBeGreaterThan(3);
    for (let i = 1; i < a.length; i++) expect(a[i - 1].priority).toBeGreaterThanOrEqual(a[i].priority);
  });

  it("correcting the photo row (FR-9) removes exception X1", () => {
    const fixed = datasets.map((d) => {
      if (d.kind !== "vendor_statement" || d.vendorKey !== "SGG") return d;
      return { ...d, lines: d.lines.map((l) => (l.docNo === "SGG-1051" ? { ...l, debit: 472000, edited: true, confidence: 1 } : l)) };
    });
    const r2 = runReconciliation(fixed);
    expect(r2.exceptions).toHaveLength(manifest.expectedExceptions.length - 1);
    expect(r2.exceptions.some((e) => e.keys.docNoNorm === "SGG1051")).toBe(false);
  });
});
