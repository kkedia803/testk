import { CONTRACTS } from "../config/contracts";
import { PLATFORMS, VENDORS } from "../config/entity";
import type { RulesConfig } from "../config/rules-config";
import { dayDiff } from "../domain/dates";
import { fnv1a } from "../domain/hash";
import { mulBps } from "../domain/money";
import { isValidGstin } from "../domain/gstin";
import { invoiceSimilarity, normInvoiceNo, numericCore } from "../domain/normalise";
import type {
  BankTxn, FieldDiff, GstInvoice, LedgerEntry, MatchResult, OutletKey, Paise, ParsedDataset, RecordStatus, SettlementCycle, SettlementRecord, VendorInvoice,
} from "../domain/types";
import { blocked, runPasses, type PassDef } from "./match";
import { outletKey, type Facts, type OrderAnomaly } from "./facts";

const rank: Record<RecordStatus, number> = { matched: 0, unmatched: 1, mismatched: 2 };

export function emptyFacts(cfg: RulesConfig): Facts {
  return {
    cfg, results: [], status: new Map(), excluded: new Set(), hasTally: false, hasBank: false, hasGst: false, hasOrders: false, hasVendors: false, bankRange: null,
    vendorsWithStatement: new Set(), duplicates: [], vendorPairs: [], vendorOrphanLines: [], booksOrphanEntries: [], cycles: [], cycleOrders: new Map(), cycleBank: [],
    cycleJournal: [], orderAnomalies: [], bankPairs: [], bankOrphans: [], entryOrphans: [], gstPairs: [], gstBooksOrphans: [], gst2bOrphans: [], gstInvalid: [], warnings: [],
  };
}

function mark(f: Facts, id: string, status: RecordStatus, resultId: string | null, note?: string) {
  const cur = f.status.get(id);
  if (!cur || rank[status] > rank[cur.status]) f.status.set(id, { status, resultId, note });
}

function addResult(f: Facts, r: Omit<MatchResult, "id">, seed: string): MatchResult {
  const res: MatchResult = { id: `m:${r.recon}:${fnv1a(seed)}`, ...r };
  f.results.push(res);
  return res;
}

const diffOf = (field: string, left: Paise, right: Paise, tol: Paise): FieldDiff => ({ field, left, right, deltaPaise: left - right, withinTolerance: Math.abs(left - right) <= tol });

export interface Collected {
  entries: LedgerEntry[];
  statements: Extract<ParsedDataset, { kind: "vendor_statement" }>[];
  orders: SettlementRecord[];
  bank: BankTxn[];
  gst2b: GstInvoice[];
  warnings: string[];
}

export function collect(datasets: ParsedDataset[]): Collected {
  const warnings: string[] = [];
  const entries: LedgerEntry[] = [];
  const seen = new Set<string>();
  const ordered = [...datasets].sort((a, b) => (a.kind === "tally_daybook" ? 0 : 1) - (b.kind === "tally_daybook" ? 0 : 1));
  for (const d of ordered) {
    if (d.kind !== "tally_daybook" && d.kind !== "tally_ledger") continue;
    for (const e of d.entries) {
      const k = `${e.voucherType}|${e.voucherNo}`;
      if (seen.has(k)) continue;
      seen.add(k);
      entries.push(e);
    }
  }
  const bank: BankTxn[] = [];
  const fps = new Set<string>();
  for (const d of datasets) {
    if (d.kind !== "bank_statement") continue;
    if (fps.has(d.fingerprint)) { warnings.push("A duplicate bank statement was ignored."); continue; }
    fps.add(d.fingerprint);
    bank.push(...d.txns);
  }
  return {
    entries,
    statements: datasets.filter((d): d is Extract<ParsedDataset, { kind: "vendor_statement" }> => d.kind === "vendor_statement"),
    orders: datasets.flatMap((d) => (d.kind === "swiggy_payout" || d.kind === "zomato_payout" ? d.orders : [])),
    bank,
    gst2b: datasets.flatMap((d) => (d.kind === "gstr2b" ? d.invoices : [])),
    warnings,
  };
}

// ====================================================================================
// Vendor reconciliation: Tally books <-> vendor statements   (FR-10)
// ====================================================================================
export function reconVendor(f: Facts, c: Collected): void {
  const cfg = f.cfg;
  const tol = cfg.amountTolPaise;
  const byVendor = new Map<string, VendorInvoice[]>();
  for (const s of c.statements) {
    f.vendorsWithStatement.add(s.vendorKey);
    for (const l of s.lines) {
      if (l.docType === "opening" || l.docType === "other") continue;
      (byVendor.get(s.vendorKey) ?? byVendor.set(s.vendorKey, []).get(s.vendorKey)!).push(l);
    }
  }
  f.hasVendors = c.statements.length > 0;
  // prepass: duplicate purchase bills in books
  const purchases = c.entries.filter((e) => e.voucherType === "Purchase" && e.partyKey && e.billRefNorm);
  const groups = new Map<string, LedgerEntry[]>();
  for (const e of purchases) (groups.get(`${e.partyKey}|${e.billRefNorm}`) ?? groups.set(`${e.partyKey}|${e.billRefNorm}`, []).get(`${e.partyKey}|${e.billRefNorm}`)!).push(e);
  const dupExcluded = new Set<string>();
  groups.forEach((es, k) => {
    if (es.length < 2) return;
    es.sort((a, b) => a.date.localeCompare(b.date) || a.voucherNo.localeCompare(b.voucherNo));
    es.slice(1).forEach((x) => dupExcluded.add(x.id));
    const v = VENDORS.find((x) => x.key === es[0].partyKey);
    f.duplicates.push({ vendorKey: es[0].partyKey!, vendorName: v?.name ?? es[0].partyLedger, docNoNorm: k.split("|")[1], billRef: es[0].billRef ?? "", entries: es });
    const res = addResult(f, { recon: "vendor", outletId: outletKey(es[0].outletId), status: "mismatched", method: "exact", score: 1, leftIds: [], rightIds: es.map((x) => x.id), thirdIds: [], diffs: [], notes: [`Booked ${es.length} times with the same bill reference`] }, `dup|${k}`);
    es.forEach((x, i) => { if (i > 0) mark(f, x.id, "mismatched", res.id, "Duplicate booking"); });
  });
  f.excluded = dupExcluded;

  for (const vendorKey of Array.from(f.vendorsWithStatement)) {
    const lines = byVendor.get(vendorKey) ?? [];
    const vEntries = c.entries.filter((e) => e.partyKey === vendorKey && !dupExcluded.has(e.id));
    const cls = {
      invoice: { L: lines.filter((l) => l.docType === "invoice" || l.docType === "debit_note"), R: vEntries.filter((e) => e.voucherType === "Purchase") },
      payment: { L: lines.filter((l) => l.docType === "payment"), R: vEntries.filter((e) => e.voucherType === "Payment") },
      credit_note: { L: lines.filter((l) => l.docType === "credit_note"), R: vEntries.filter((e) => e.voucherType === "Debit Note") },
    } as const;
    for (const kind of ["invoice", "payment", "credit_note"] as const) {
      const { L, R } = cls[kind];
      const amtL = (l: VendorInvoice) => l.debit || l.credit;
      const vendorPasses: PassDef<VendorInvoice, LedgerEntry>[] = [
        { name: "exact", method: "exact", score: 1, test: (l, r) => (l.docNoNorm && r.billRefNorm && l.docNoNorm === r.billRefNorm ? 0 : null) },
        {
          name: "fuzzy", method: "fuzzy", score: 0.85,
          test: (l, r) => {
            if (!l.docNoNorm || !r.billRefNorm) return null;
            const core = numericCore(l.docNoNorm) !== "" && numericCore(l.docNoNorm) === numericCore(r.billRefNorm);
            if (!(core || invoiceSimilarity(l.docNoNorm, r.billRefNorm) >= 0.8)) return null;
            return Math.abs(amtL(l) - r.amount) <= tol ? 1 : null;
          },
        },
        {
          name: "amount_date", method: "amount_date", score: 0.7,
          test: (l, r) => {
            if (!l.date) return null;
            const dd = Math.abs(dayDiff(l.date, r.date));
            return Math.abs(amtL(l) - r.amount) <= tol && dd <= cfg.vendorDateWindowDays ? 2 + dd : null;
          },
        },
      ];
      const out = runPasses(L, R, blocked(vendorPasses, () => vendorKey));
      for (const p of out.pairs) {
        const diff = amtL(p.l) - p.r.amount;
        const ok = Math.abs(diff) <= tol;
        const notes: string[] = [];
        if (p.method === "fuzzy") notes.push(`Matched on similar numbers '${p.r.billRef}' ≈ '${p.l.docNo}'`);
        const res = addResult(f, {
          recon: "vendor", outletId: outletKey(p.r.outletId ?? p.l.shipTo), status: ok ? "matched" : "mismatched", method: p.method, score: p.score,
          leftIds: [p.l.id], rightIds: [p.r.id], thirdIds: [], diffs: [diffOf("amount", amtL(p.l), p.r.amount, tol)], notes,
        }, `v|${p.l.id}|${p.r.id}`);
        f.vendorPairs.push({ entry: p.r, line: p.l, method: p.method, resultId: res.id, diff, kind });
        mark(f, p.l.id, ok ? "matched" : "mismatched", res.id);
        mark(f, p.r.id, ok ? "matched" : "mismatched", res.id);
      }
      for (const l of out.leftOrphans) {
        const res = addResult(f, { recon: "vendor", outletId: outletKey(l.shipTo), status: "unmatched", method: "none", score: 0, leftIds: [l.id], rightIds: [], thirdIds: [], diffs: [], notes: ["On the vendor statement but not in Tally"] }, `vo|${l.id}`);
        f.vendorOrphanLines.push(l);
        mark(f, l.id, "unmatched", res.id);
      }
      for (const e of out.rightOrphans) {
        if (e.date < `${cfg.period}-01` || e.date > cfg.periodEnd) continue; // outside the statement period
        const res = addResult(f, { recon: "vendor", outletId: outletKey(e.outletId), status: "unmatched", method: "none", score: 0, leftIds: [], rightIds: [e.id], thirdIds: [], diffs: [], notes: ["In Tally but not on the vendor statement"] }, `bo|${e.id}`);
        f.booksOrphanEntries.push(e);
        mark(f, e.id, "unmatched", res.id);
      }
    }
  }
}

// ====================================================================================
// Aggregator reconciliation: settlement reports <-> bank <-> Tally   (FR-11)
// ====================================================================================
export function buildCycles(orders: SettlementRecord[]): { cycles: SettlementCycle[]; byCycle: Map<string, SettlementRecord[]> } {
  const byCycle = new Map<string, SettlementRecord[]>();
  for (const o of orders) (byCycle.get(o.cycleId) ?? byCycle.set(o.cycleId, []).get(o.cycleId)!).push(o);
  const cycles: SettlementCycle[] = [];
  byCycle.forEach((os, cycleId) => {
    const first = os[0];
    const gross = os.reduce((a, o) => a + (o.status === "cancelled" ? 0 : o.itemTotal + o.packaging - o.restaurantDiscount), 0);
    cycles.push({
      id: `cycle:${cycleId}`, platform: first.platform, outletId: first.outletId, cycleId, start: first.cycleStart, end: first.cycleEnd, expectedPayoutDate: first.payoutDate,
      utr: os.find((o) => o.utr)?.utr ?? null, orderCount: os.length, gross, commission: os.reduce((a, o) => a + o.commission, 0), commissionGst: os.reduce((a, o) => a + o.commissionGst, 0),
      tds: os.reduce((a, o) => a + o.tds, 0), tcs: os.reduce((a, o) => a + o.tcs, 0),
      otherDeductions: os.reduce((a, o) => a + o.pgCharges + o.platformFee + o.adSpend + o.penalties + o.refundDeduction + o.otherAdjustments, 0),
      netPayout: os.reduce((a, o) => a + o.netPayout, 0), orderIds: os.map((o) => o.orderId),
    });
  });
  cycles.sort((a, b) => a.start.localeCompare(b.start) || a.cycleId.localeCompare(b.cycleId));
  return { cycles, byCycle };
}

export const orderGross = (o: SettlementRecord): Paise => (o.status === "cancelled" ? 0 : o.itemTotal + o.packaging - o.restaurantDiscount);

function orderAnomalies(f: Facts): OrderAnomaly[] {
  const cfg = f.cfg;
  const out: OrderAnomaly[] = [];
  f.cycleOrders.forEach((os) => {
    const seen = new Map<string, SettlementRecord[]>();
    for (const o of os) {
      (seen.get(o.orderId) ?? seen.set(o.orderId, []).get(o.orderId)!).push(o);
      if (o.status === "cancelled") continue;
      const gross = orderGross(o);
      const contract = cfg.contractCommissionBps[o.platform];
      if (o.commissionRateBps > contract + cfg.rateTolBps) {
        const commDiff = o.commission - mulBps(gross, contract);
        out.push({ kind: "commission", order: o, amount: Math.round(commDiff * (1 + cfg.gstOnFeesBps / 10000)), detail: { rateBps: o.commissionRateBps, contractBps: contract } });
      }
      const expTds = mulBps(gross, cfg.tdsRateBps);
      if (Math.abs(o.tds - expTds) > 1) out.push({ kind: "tds", order: o, amount: o.tds - expTds, detail: { actual: o.tds, expected: expTds } });
      if (o.refundDeduction > 0) out.push({ kind: "refund", order: o, amount: o.refundDeduction, detail: {} });
      const recomputed = gross - o.commission - o.commissionGst - o.pgCharges - o.platformFee - o.adSpend - o.penalties - o.refundDeduction - o.otherAdjustments - o.tds - o.tcs;
      if (Math.abs(recomputed - o.netPayout) > cfg.settlementArithTolPaise) out.push({ kind: "arith", order: o, amount: Math.abs(recomputed - o.netPayout), detail: { stated: o.netPayout, recomputed } });
    }
    seen.forEach((lines) => {
      if (lines.length > 1) lines.slice(1).forEach((l) => out.push({ kind: "duplicate", order: l, amount: l.netPayout, detail: { copies: lines.length } }));
    });
  });
  return out;
}

const isAggBank = (b: BankTxn) => b.deposit > 0 && b.platform !== null && b.outletId !== null;
const bankLine = (e: LedgerEntry) => e.lines.find((l, i) => i > 0 && /bank/i.test(l.ledger)) ?? e.lines.find((l) => /bank/i.test(l.ledger));
const touchesBank = (e: LedgerEntry) => (e.voucherType === "Receipt" || e.voucherType === "Payment" || e.voucherType === "Contra") && !!bankLine(e);

export function reconAggregator(f: Facts, c: Collected): void {
  const cfg = f.cfg;
  const tol = cfg.amountTolPaise;
  f.hasOrders = c.orders.length > 0;
  f.hasBank = c.bank.length > 0;
  f.hasTally = c.entries.length > 0;
  if (f.hasBank) {
    const ds = c.bank.map((b) => b.date).sort();
    f.bankRange = { from: ds[0], to: ds[ds.length - 1] };
  }
  const { cycles, byCycle } = buildCycles(c.orders);
  f.cycles = cycles;
  f.cycleOrders = byCycle;
  f.orderAnomalies = orderAnomalies(f);

  // --- cycle <-> bank credit
  const cb: Facts["cycleBank"] = [];
  if (f.hasBank) {
    const credits = c.bank.filter(isAggBank);
    const key = (x: SettlementCycle | BankTxn, side: "L" | "R") => (side === "L" ? `${(x as SettlementCycle).platform}|${(x as SettlementCycle).outletId}` : `${(x as BankTxn).platform}|${(x as BankTxn).outletId}`);
    const cbPasses: PassDef<SettlementCycle, BankTxn>[] = [
      { name: "utr", method: "utr", score: 1, test: (cy: SettlementCycle, b: BankTxn) => (cy.utr && b.utr === cy.utr ? 0 : null) },
      { name: "amount_date", method: "amount_date", score: 0.8, test: (cy: SettlementCycle, b: BankTxn) => { const dd = dayDiff(cy.expectedPayoutDate, b.date); return Math.abs(cy.netPayout - b.deposit) <= tol && dd >= -1 && dd <= 7 ? 1 + Math.abs(dd) : null; } },
      { name: "near", method: "fuzzy", score: 0.5, test: (cy: SettlementCycle, b: BankTxn) => { const dd = dayDiff(cy.expectedPayoutDate, b.date); const rel = Math.abs(cy.netPayout - b.deposit) / Math.max(1, cy.netPayout); return rel <= cfg.nearMatchPct && dd >= -1 && dd <= 7 ? 5 + rel : null; } },
    ];
    const out = runPasses(cycles, credits, blocked(cbPasses, key as PassDef<SettlementCycle, BankTxn>["block"]));
    for (const p of out.pairs) {
      const ok = Math.abs(p.l.netPayout - p.r.deposit) <= tol;
      const res = addResult(f, { recon: "aggregator", outletId: p.l.outletId, status: ok ? "matched" : "mismatched", method: p.method, score: p.score, leftIds: [p.l.id], rightIds: [p.r.id], thirdIds: [], diffs: [diffOf("net payout", p.l.netPayout, p.r.deposit, tol)], notes: [] }, `cb|${p.l.id}|${p.r.id}`);
      cb.push({ cycle: p.l, bank: p.r, resultId: res.id, method: p.method });
      mark(f, p.r.id, ok ? "matched" : "mismatched", res.id);
    }
    for (const cy of out.leftOrphans) {
      const res = addResult(f, { recon: "aggregator", outletId: cy.outletId, status: "unmatched", method: "none", score: 0, leftIds: [cy.id], rightIds: [], thirdIds: [], diffs: [], notes: ["No bank credit found for this settlement cycle"] }, `cbo|${cy.id}`);
      cb.push({ cycle: cy, bank: null, resultId: res.id, method: "none" });
    }
  }
  f.cycleBank = cb;

  // --- cycle <-> Tally journal
  const journals = c.entries.filter((e) => e.voucherType === "Journal" && e.cycleRef);
  for (const cy of cycles) {
    const j = journals.find((e) => e.cycleRef === cy.cycleId) ?? null;
    if (!j) { f.cycleJournal.push({ cycle: cy, journal: null, resultId: "" }); continue; }
    const salesCredit = j.lines.reduce((a, l) => a + l.credit, 0);
    const diffs = [diffOf("net receivable", cy.netPayout, j.amount, tol), diffOf("gross sales", cy.gross, salesCredit, tol)];
    const ok = diffs.every((d) => d.withinTolerance);
    const res = addResult(f, { recon: "aggregator", outletId: cy.outletId, status: ok ? "matched" : "mismatched", method: "exact", score: 1, leftIds: [cy.id], rightIds: [j.id], thirdIds: [], diffs, notes: [] }, `cj|${cy.id}|${j.id}`);
    f.cycleJournal.push({ cycle: cy, journal: j, resultId: res.id });
    mark(f, j.id, ok ? "matched" : "mismatched", res.id);
  }

  // --- order statuses
  const bad = new Map<string, string>();
  for (const a of f.orderAnomalies) bad.set(a.order.id, a.kind);
  for (const cy of cycles) {
    const link = f.cycleBank.find((x) => x.cycle.id === cy.id);
    const cycleBad = link?.bank ? Math.abs(cy.netPayout - link.bank.deposit) > tol : false;
    for (const o of byCycle.get(cy.cycleId) ?? []) {
      if (bad.has(o.id)) mark(f, o.id, "mismatched", link?.resultId ?? null, `Order-level issue: ${bad.get(o.id)}`);
      else if (!f.hasBank) mark(f, o.id, "matched", null);
      else if (!link?.bank && cy.expectedPayoutDate > cfg.periodEnd) f.excluded.add(o.id); // payout in transit: not yet reconcilable
      else if (!link?.bank) mark(f, o.id, "unmatched", link?.resultId ?? null, "No bank credit for this cycle");
      else mark(f, o.id, cycleBad ? "mismatched" : "matched", link.resultId);
    }
  }

  // --- bank <-> Tally bank vouchers (all bank lines, not only aggregator credits)
  if (f.hasBank && f.hasTally) {
    const bankEntries = c.entries.filter(touchesBank);
    const dirOf = (e: LedgerEntry) => (bankLine(e)!.debit > 0 ? "in" : "out");
    const amtOf = (e: LedgerEntry) => { const l = bankLine(e)!; return l.debit || l.credit; };
    const btPasses: PassDef<BankTxn, LedgerEntry>[] = [
      { name: "utr", method: "utr", score: 1, test: (b: BankTxn, e: LedgerEntry) => (b.utr && e.utr && b.utr === e.utr ? 0 : null) },
      { name: "exact", method: "amount_date", score: 0.9, test: (b: BankTxn, e: LedgerEntry) => { const dd = Math.abs(dayDiff(b.date, e.date)); return Math.abs((b.deposit || b.withdrawal) - amtOf(e)) <= tol && dd <= 2 ? 1 + dd : null; } },
    ];
    const out = runPasses(c.bank, bankEntries, blocked(btPasses, (x, side) => (side === "L" ? ((x as BankTxn).deposit > 0 ? "in" : "out") : dirOf(x as LedgerEntry))));
    for (const p of out.pairs) {
      const bankAmt = p.l.deposit || p.l.withdrawal;
      const diff = bankAmt - amtOf(p.r);
      const ok = Math.abs(diff) <= tol;
      const res = addResult(f, { recon: "aggregator", outletId: outletKey(p.r.outletId ?? p.l.outletId), status: ok ? "matched" : "mismatched", method: p.method, score: p.score, leftIds: [p.l.id], rightIds: [p.r.id], thirdIds: [], diffs: [diffOf("amount", bankAmt, amtOf(p.r), tol)], notes: [] }, `bt|${p.l.id}|${p.r.id}`);
      f.bankPairs.push({ bank: p.l, entry: p.r, entryAmount: amtOf(p.r), resultId: res.id, method: p.method });
      mark(f, p.l.id, ok ? "matched" : "mismatched", res.id);
      mark(f, p.r.id, ok ? "matched" : "mismatched", res.id);
    }
    for (const b of out.leftOrphans) {
      const res = addResult(f, { recon: "aggregator", outletId: outletKey(b.outletId), status: "unmatched", method: "none", score: 0, leftIds: [b.id], rightIds: [], thirdIds: [], diffs: [], notes: ["Bank transaction with no voucher in Tally"] }, `bo|${b.id}`);
      f.bankOrphans.push(b);
      mark(f, b.id, "unmatched", res.id);
    }
    for (const e of out.rightOrphans) {
      if (f.bankRange && (e.date < f.bankRange.from || e.date > f.bankRange.to)) continue; // outside the statement period
      const res = addResult(f, { recon: "aggregator", outletId: outletKey(e.outletId), status: "unmatched", method: "none", score: 0, leftIds: [], rightIds: [e.id], thirdIds: [], diffs: [], notes: ["Tally voucher with no bank transaction"] }, `eo|${e.id}`);
      f.entryOrphans.push(e);
      mark(f, e.id, "unmatched", res.id);
    }
  }
  void CONTRACTS; void PLATFORMS;
}

// ====================================================================================
// GST reconciliation: Tally books <-> GSTR-2B   (FR-12)
// ====================================================================================
export function reconGst(f: Facts, c: Collected): void {
  const cfg = f.cfg;
  const tol = cfg.amountTolPaise;
  f.hasGst = c.gst2b.length > 0;
  if (!f.hasGst) return;
  // books side: group GST-bearing vouchers by GSTIN + normalised bill ref (handles one monthly invoice booked across many journals)
  const groups = new Map<string, LedgerEntry[]>();
  for (const e of c.entries) {
    if (f.excluded.has(e.id)) continue;
    if (!(e.voucherType === "Purchase" || e.voucherType === "Journal")) continue;
    if (!(e.cgst + e.sgst + e.igst > 0) || !e.partyGstin || !e.billRefNorm) continue;
    const k = `${e.partyGstin}|${e.billRefNorm}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(e);
  }
  const books: GstInvoice[] = [];
  groups.forEach((es, k) => {
    const [gstin, norm] = k.split("|");
    es.sort((a, b) => a.date.localeCompare(b.date));
    const outlets = new Set(es.map((e) => e.outletId));
    const sum = (fn: (e: LedgerEntry) => number) => es.reduce((a, e) => a + fn(e), 0);
    const taxable = sum((e) => e.taxable), igst = sum((e) => e.igst), cgst = sum((e) => e.cgst), sgst = sum((e) => e.sgst);
    books.push({
      id: `gst:books:${gstin}:${norm}`, source: "tally", supplierGstin: gstin, supplierName: VENDORS.find((v) => v.gstin === gstin)?.name ?? Object.values(PLATFORMS).find((p) => p.gstin === gstin)?.legalName ?? es[0].partyLedger,
      invoiceNo: es[0].billRef ?? "", invoiceNoNorm: norm, invoiceDate: es[0].date, taxable, igst, cgst, sgst, cess: 0, total: taxable + igst + cgst + sgst, itcAvailable: true, period: es[0].date.slice(0, 7),
      outletId: outlets.size === 1 ? es[0].outletId : null, ledgerEntryIds: es.map((e) => e.id), ref: es[0].ref,
    });
  });
  f.gstInvalid = books.filter((b) => !isValidGstin(b.supplierGstin));
  const totalTax = (g: GstInvoice) => g.igst + g.cgst + g.sgst;
  const gstPasses: PassDef<GstInvoice, GstInvoice>[] = [
    { name: "exact", method: "exact", score: 1, test: (b: GstInvoice, t: GstInvoice) => (b.invoiceNoNorm === t.invoiceNoNorm ? 0 : null) },
    {
      name: "normalised", method: "fuzzy", score: 0.8,
      test: (b: GstInvoice, t: GstInvoice) => (numericCore(b.invoiceNoNorm) !== "" && numericCore(b.invoiceNoNorm) === numericCore(t.invoiceNoNorm) && Math.abs(b.taxable - t.taxable) <= tol ? 1 : null),
    },
    { name: "amount_date", method: "amount_date", score: 0.6, test: (b: GstInvoice, t: GstInvoice) => { const dd = Math.abs(dayDiff(b.invoiceDate, t.invoiceDate)); return Math.abs(b.taxable - t.taxable) <= tol && Math.abs(totalTax(b) - totalTax(t)) <= tol && dd <= 5 ? 2 + dd : null; } },
  ];
  const out = runPasses(books, c.gst2b, blocked(gstPasses, (x) => (x as GstInvoice).supplierGstin));
  for (const p of out.pairs) {
    const fields: ("taxable" | "igst" | "cgst" | "sgst")[] = ["taxable", "igst", "cgst", "sgst"];
    const diffs = fields.map((k) => diffOf(k, p.l[k], p.r[k], tol));
    const suggested = p.l.invoiceNoNorm !== p.r.invoiceNoNorm;
    const ok = diffs.every((d) => d.withinTolerance) && !suggested;
    const res = addResult(f, {
      recon: "gst", outletId: outletKey(p.l.outletId), status: ok ? "matched" : "mismatched", method: p.method, score: p.score, leftIds: [p.l.id], rightIds: [p.r.id], thirdIds: p.l.ledgerEntryIds ?? [], diffs,
      notes: suggested ? [`Invoice number differs: books '${p.l.invoiceNo}' vs 2B '${p.r.invoiceNo}'`] : [],
    }, `g|${p.l.id}|${p.r.id}`);
    f.gstPairs.push({ books: p.l, twoB: p.r, method: p.method, resultId: res.id, suggested, diffs: fields.map((k) => ({ field: k, books: p.l[k], twoB: p.r[k] })) });
    mark(f, p.r.id, ok ? "matched" : "mismatched", res.id);
    (p.l.ledgerEntryIds ?? []).forEach((id) => mark(f, id, ok ? "matched" : "mismatched", res.id));
  }
  for (const b of out.leftOrphans) {
    const res = addResult(f, { recon: "gst", outletId: outletKey(b.outletId), status: "unmatched", method: "none", score: 0, leftIds: [b.id], rightIds: [], thirdIds: b.ledgerEntryIds ?? [], diffs: [], notes: ["In Tally with input GST but not in GSTR-2B"] }, `gbo|${b.id}`);
    f.gstBooksOrphans.push(b);
    (b.ledgerEntryIds ?? []).forEach((id) => mark(f, id, "unmatched", res.id));
  }
  for (const t of out.rightOrphans) {
    const res = addResult(f, { recon: "gst", outletId: "COMPANY", status: "unmatched", method: "none", score: 0, leftIds: [], rightIds: [t.id], thirdIds: [], diffs: [], notes: ["In GSTR-2B but not booked in Tally"] }, `g2o|${t.id}`);
    f.gst2bOrphans.push(t);
    mark(f, t.id, "unmatched", res.id);
  }
}

export { normInvoiceNo };
export type { OutletKey };
