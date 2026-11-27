import type { RulesConfig } from "../../config/rules-config";
import { dayDiff } from "../../domain/dates";
import { formatBps, formatINR } from "../../domain/format";
import { isDigitTransposition } from "../../domain/normalise";
import type { EvidenceItem, ExceptionType, ISODate, ImpactKind, OutletKey, Paise, ReconId, Severity, SourceKind } from "../../domain/types";
import { VENDORS } from "../../config/entity";
import type { Facts } from "../facts";
import { outletKey } from "../facts";
import { mkBank, mkCycle, mkEntry, mkGst, mkLine, mkOrder, newFacts } from "./fixtures";

export interface RuleHit {
  type: ExceptionType;
  title: string;
  explanation: string;
  amount: Paise;
  outletId: OutletKey;
  counterparty: string;
  date: ISODate;
  keys: Record<string, string>;
  recordIds: { side: SourceKind; ids: string[] }[];
  evidence: EvidenceItem[];
  matchResultId: string | null;
  linkKey?: string;
  vars: Record<string, string | number>;
  severity?: Severity;
  impactKind?: ImpactKind;
  lowConfidence?: boolean;
  defaultStatus?: "open" | "expected";
  primarySource: SourceKind;
}

export interface RuleExample { name: string; expectHits: number; build: () => Facts }
export interface Rule {
  id: string;
  name: string;
  recon: ReconId;
  exceptionTypes: ExceptionType[];
  description: string;
  severity: Severity;
  impactKind: ImpactKind;
  params: (cfg: RulesConfig) => Record<string, string | number>;
  check: (f: Facts) => RuleHit[];
  examples: RuleExample[];
}

const inr = (p: Paise) => formatINR(p);
const vendorName = (k: string) => VENDORS.find((v) => v.key === k)?.name ?? k;
const PLAT = (p: string) => (p === "swiggy" ? "Swiggy" : "Zomato");

const byCycle = <T extends { order: { cycleId: string } }>(xs: T[]) => {
  const m = new Map<string, T[]>();
  for (const x of xs) (m.get(x.order.cycleId) ?? m.set(x.order.cycleId, []).get(x.order.cycleId)!).push(x);
  return m;
};

// ---------------------------------------------------------------- vendor rules
const V01: Rule = {
  id: "R-V01", name: "Duplicate vendor bill in books", recon: "vendor", exceptionTypes: ["VENDOR_DUPLICATE_BILL"], severity: "high", impactKind: "cash_at_risk",
  description: "The same vendor bill reference is booked more than once in Tally. The duplicate is excluded from matching and flagged so it is not paid twice.",
  params: () => ({}),
  check: (f) => f.duplicates.map((g) => {
    const dup = g.entries[g.entries.length - 1];
    return {
      type: "VENDOR_DUPLICATE_BILL", title: `Duplicate booking of ${g.vendorName} bill ${g.billRef}`,
      explanation: `${g.entries.length} vouchers (${g.entries.map((e) => e.voucherNo).join(", ")}) carry the same bill reference. The vendor statement should list it once, so the extra booking is a duplicate liability.`,
      amount: dup.amount, outletId: outletKey(g.entries[0].outletId), counterparty: g.vendorName, date: dup.date, keys: { vendorKey: g.vendorKey, docNoNorm: g.docNoNorm },
      recordIds: [{ side: "tally", ids: g.entries.map((e) => e.id) }], matchResultId: null, linkKey: `${g.vendorKey}|${g.docNoNorm}`, primarySource: "tally",
      evidence: g.entries.map((e) => ({ label: `Voucher ${e.voucherNo}`, value: `${e.date} · ${inr(e.amount)} · ${e.billRef}`, recordId: e.id, source: "tally" as const })),
      vars: { vendor: g.vendorName, inv: g.billRef, vchNo2: dup.voucherNo, amt: dup.amount },
    };
  }),
  examples: [
    { name: "same bill booked twice", expectHits: 1, build: () => { const f = newFacts(); f.duplicates = [{ vendorKey: "FFA", vendorName: "Fresh Farms Agro Pvt Ltd", docNoNorm: "FFA412", billRef: "FFA/2526/0412", entries: [mkEntry(), mkEntry({ id: "tally:Purchase:P-2", voucherNo: "P-2" })] }]; return f; } },
    { name: "no duplicates", expectHits: 0, build: () => newFacts() },
  ],
};

const V02: Rule = {
  id: "R-V02", name: "Vendor invoice missing in books", recon: "vendor", exceptionTypes: ["VENDOR_INVOICE_MISSING_IN_BOOKS"], severity: "high", impactKind: "books_correction",
  description: "An invoice is on the vendor's statement but has no purchase voucher in Tally.", params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => f.vendorOrphanLines.filter((l) => l.docType === "invoice" || l.docType === "debit_note").map((l) => ({
    type: "VENDOR_INVOICE_MISSING_IN_BOOKS", title: `${l.vendorName}: invoice ${l.docNo} not booked in Tally`,
    explanation: `The statement shows ${l.docNo} dated ${l.date} for ${inr(l.debit)}${l.shipTo ? ` delivered to ${l.shipTo === "KOR" ? "Koramangala" : "Indiranagar"}` : ""}, but no matching purchase voucher exists.`,
    amount: l.debit, outletId: outletKey(l.shipTo), counterparty: l.vendorName, date: l.date ?? "2026-10-31", keys: { vendorKey: l.vendorKey, docNoNorm: l.docNoNorm ?? "" },
    recordIds: [{ side: "vendor", ids: [l.id] }], matchResultId: null, linkKey: `${l.vendorKey}|${l.docNoNorm}`, primarySource: "vendor", lowConfidence: l.confidence < 0.8,
    evidence: [{ label: "Statement line", value: `${l.date} · ${l.docNo} · ${inr(l.debit)}`, recordId: l.id, source: "vendor" }],
    vars: { vendor: l.vendorName, inv: l.docNo ?? "", amt: l.debit, outlet: l.shipTo === "KOR" ? "Koramangala" : l.shipTo === "IND" ? "Indiranagar" : "the right outlet" },
  })),
  examples: [
    { name: "statement invoice with no voucher", expectHits: 1, build: () => { const f = newFacts(); f.vendorOrphanLines = [mkLine()]; return f; } },
    { name: "statement payment is not an invoice", expectHits: 0, build: () => { const f = newFacts(); f.vendorOrphanLines = [mkLine({ docType: "payment", debit: 0, credit: 5000 })]; return f; } },
  ],
};

const V03: Rule = {
  id: "R-V03", name: "Books invoice missing on vendor statement", recon: "vendor", exceptionTypes: ["BOOKS_INVOICE_MISSING_IN_VENDOR"], severity: "medium", impactKind: "books_correction",
  description: "A purchase booked in Tally falls inside the statement period but is not on the vendor's statement.", params: () => ({}),
  check: (f) => f.booksOrphanEntries.filter((e) => e.voucherType === "Purchase").map((e) => ({
    type: "BOOKS_INVOICE_MISSING_IN_VENDOR", title: `${e.partyLedger}: bill ${e.billRef} not on vendor statement`, explanation: `Voucher ${e.voucherNo} (${inr(e.amount)}) has no counterpart on the vendor's statement.`,
    amount: e.amount, outletId: outletKey(e.outletId), counterparty: e.partyLedger, date: e.date, keys: { vendorKey: e.partyKey ?? "", docNoNorm: e.billRefNorm ?? "" },
    recordIds: [{ side: "tally", ids: [e.id] }], matchResultId: null, primarySource: "tally",
    evidence: [{ label: `Voucher ${e.voucherNo}`, value: `${e.date} · ${inr(e.amount)}`, recordId: e.id, source: "tally" }], vars: { vendor: e.partyLedger, inv: e.billRef ?? "", amt: e.amount },
  })),
  examples: [
    { name: "purchase not on statement", expectHits: 1, build: () => { const f = newFacts(); f.booksOrphanEntries = [mkEntry()]; return f; } },
    { name: "payment orphan is another rule", expectHits: 0, build: () => { const f = newFacts(); f.booksOrphanEntries = [mkEntry({ voucherType: "Payment" })]; return f; } },
  ],
};

const V04: Rule = {
  id: "R-V04", name: "Vendor amount mismatch", recon: "vendor", exceptionTypes: ["VENDOR_AMOUNT_MISMATCH"], severity: "medium", impactKind: "books_correction",
  description: "A statement line and its Tally voucher agree on the document but differ in amount by more than the tolerance. Digit transpositions are called out; differences under ₹100 are low severity.",
  params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => f.vendorPairs.filter((p) => p.kind !== "payment" && Math.abs(p.diff) > f.cfg.amountTolPaise).map((p) => {
    const vAmt = p.line.debit || p.line.credit;
    const transposition = isDigitTransposition(Math.round(vAmt / 100), Math.round(p.entry.amount / 100));
    const amount = Math.abs(p.diff);
    return {
      type: "VENDOR_AMOUNT_MISMATCH", title: `${p.line.vendorName}: ${p.line.docNo} differs by ${inr(amount)}`,
      explanation: `Vendor statement ${inr(vAmt)} vs Tally ${inr(p.entry.amount)}${transposition ? " (looks like a digit transposition)" : ""}.`, amount,
      severity: amount < 10000 ? "low" : "medium", outletId: outletKey(p.entry.outletId ?? p.line.shipTo), counterparty: p.line.vendorName, date: p.line.date ?? p.entry.date,
      keys: { vendorKey: p.line.vendorKey, docNoNorm: p.line.docNoNorm ?? "" }, recordIds: [{ side: "vendor", ids: [p.line.id] }, { side: "tally", ids: [p.entry.id] }], matchResultId: p.resultId,
      linkKey: `${p.line.vendorKey}|${p.line.docNoNorm}`, primarySource: "vendor", lowConfidence: p.line.confidence < 0.8,
      evidence: [{ label: "Vendor statement", value: `${p.line.docNo} · ${inr(vAmt)} · confidence ${(p.line.confidence * 100).toFixed(0)}%`, recordId: p.line.id, source: "vendor" }, { label: `Tally ${p.entry.voucherNo}`, value: `${p.entry.billRef} · ${inr(p.entry.amount)}`, recordId: p.entry.id, source: "tally" }],
      vars: { vendor: p.line.vendorName, inv: p.line.docNo ?? "", vendorAmt: vAmt, booksAmt: p.entry.amount, transposition: transposition ? 1 : 0, lowConf: p.line.confidence < 0.8 ? 1 : 0 },
    };
  }),
  examples: [
    { name: "₹360 difference", expectHits: 1, build: () => { const f = newFacts(); f.vendorPairs = [{ entry: mkEntry({ amount: 1284000 }), line: mkLine({ debit: 1248000 }), method: "exact", resultId: "m", diff: -36000, kind: "invoice" }]; return f; } },
    { name: "₹0.40 rounding is ignored", expectHits: 0, build: () => { const f = newFacts(); f.vendorPairs = [{ entry: mkEntry({ amount: 944100 }), line: mkLine({ debit: 944060 }), method: "exact", resultId: "m", diff: -40, kind: "invoice" }]; return f; } },
  ],
};

const V05: Rule = {
  id: "R-V05", name: "Vendor payment not acknowledged", recon: "vendor", exceptionTypes: ["VENDOR_PAYMENT_NOT_ACKNOWLEDGED"], severity: "medium", impactKind: "books_correction",
  description: "A payment recorded in Tally is not shown as received on the vendor statement.", params: () => ({}),
  check: (f) => f.booksOrphanEntries.filter((e) => e.voucherType === "Payment").map((e) => ({
    type: "VENDOR_PAYMENT_NOT_ACKNOWLEDGED", title: `${e.partyLedger}: payment of ${inr(e.amount)} not on statement`, explanation: `Payment ${e.voucherNo} on ${e.date}${e.utr ? ` (UTR ${e.utr})` : ""} is missing from the vendor's ledger, so their balance overstates what you owe.`,
    amount: e.amount, outletId: outletKey(e.outletId), counterparty: e.partyLedger, date: e.date, keys: { vendorKey: e.partyKey ?? "", date: e.date }, recordIds: [{ side: "tally", ids: [e.id] }], matchResultId: null, primarySource: "tally",
    evidence: [{ label: `Voucher ${e.voucherNo}`, value: `${e.date} · ${inr(e.amount)} · ${e.utr ?? "no UTR"}`, recordId: e.id, source: "tally" }],
    vars: { vendor: e.partyLedger, utr: e.utr ?? "", amt: e.amount, date: e.date },
  })),
  examples: [
    { name: "payment missing on statement", expectHits: 1, build: () => { const f = newFacts(); f.booksOrphanEntries = [mkEntry({ voucherType: "Payment", utr: "HDFCN26301123456" })]; return f; } },
    { name: "purchase orphan is another rule", expectHits: 0, build: () => { const f = newFacts(); f.booksOrphanEntries = [mkEntry()]; return f; } },
  ],
};

const V06: Rule = {
  id: "R-V06", name: "Vendor credit not in books", recon: "vendor", exceptionTypes: ["VENDOR_CREDIT_NOT_IN_BOOKS"], severity: "medium", impactKind: "recoverable",
  description: "A credit note (or payment) on the vendor statement has no matching entry in Tally.", params: () => ({}),
  check: (f) => f.vendorOrphanLines.filter((l) => l.docType === "credit_note" || l.docType === "payment").map((l) => ({
    type: "VENDOR_CREDIT_NOT_IN_BOOKS", title: `${l.vendorName}: ${l.docType === "credit_note" ? `credit note ${l.docNo}` : "payment"} of ${inr(l.credit)} not in books`,
    explanation: `The statement credits ${inr(l.credit)} (${l.description}) which Tally does not reflect.`, amount: l.credit, outletId: outletKey(l.shipTo), counterparty: l.vendorName, date: l.date ?? "2026-10-31",
    keys: { vendorKey: l.vendorKey, docNoNorm: l.docNoNorm ?? "" }, recordIds: [{ side: "vendor", ids: [l.id] }], matchResultId: null, primarySource: "vendor", lowConfidence: l.confidence < 0.8,
    evidence: [{ label: "Statement line", value: `${l.date} · ${l.docNo ?? l.description} · ${inr(l.credit)}`, recordId: l.id, source: "vendor" }], vars: { vendor: l.vendorName, cn: l.docNo ?? "", amt: l.credit },
  })),
  examples: [
    { name: "credit note not booked", expectHits: 1, build: () => { const f = newFacts(); f.vendorOrphanLines = [mkLine({ docType: "credit_note", debit: 0, credit: 215000, docNo: "SRT-CN-021" })]; return f; } },
    { name: "orphan invoice is another rule", expectHits: 0, build: () => { const f = newFacts(); f.vendorOrphanLines = [mkLine()]; return f; } },
  ],
};

// ---------------------------------------------------------------- aggregator rules
const A01: Rule = {
  id: "R-A01", name: "Payout vs bank credit", recon: "aggregator", exceptionTypes: ["AGG_SHORT_PAYMENT", "AGG_EXCESS_PAYMENT"], severity: "high", impactKind: "recoverable",
  description: "The bank credit for a settlement cycle differs from the net payout in the platform's report by more than the tolerance.", params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => f.cycleBank.filter((x) => x.bank && Math.abs(x.cycle.netPayout - x.bank.deposit) > f.cfg.amountTolPaise).map((x) => {
    const diff = x.cycle.netPayout - x.bank!.deposit;
    const short = diff > 0;
    return {
      type: short ? "AGG_SHORT_PAYMENT" : "AGG_EXCESS_PAYMENT", title: `${PLAT(x.cycle.platform)} ${x.cycle.cycleId}: ${short ? "short" : "excess"} payment of ${inr(Math.abs(diff))}`,
      explanation: `Settlement report net ${inr(x.cycle.netPayout)} but the bank credited ${inr(x.bank!.deposit)} (UTR ${x.bank!.utr}).`, amount: Math.abs(diff), impactKind: short ? "recoverable" : "none",
      outletId: x.cycle.outletId, counterparty: `${PLAT(x.cycle.platform)} – ${x.cycle.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: x.bank!.date, keys: { platform: x.cycle.platform, cycleId: x.cycle.cycleId },
      recordIds: [{ side: x.cycle.platform, ids: [x.cycle.id] }, { side: "bank", ids: [x.bank!.id] }], matchResultId: x.resultId, linkKey: x.cycle.cycleId, primarySource: x.cycle.platform,
      evidence: [{ label: "Settlement report net", value: inr(x.cycle.netPayout), recordId: x.cycle.id, source: x.cycle.platform }, { label: "Bank credit", value: `${inr(x.bank!.deposit)} on ${x.bank!.date}`, recordId: x.bank!.id, source: "bank" }, { label: "Difference", value: inr(Math.abs(diff)) }],
      vars: { platform: PLAT(x.cycle.platform), cycle: x.cycle.cycleId, amt: Math.abs(diff), net: x.cycle.netPayout, credited: x.bank!.deposit, utr: x.bank!.utr ?? "" },
    } as RuleHit;
  }),
  examples: [
    { name: "₹3,250 short", expectHits: 1, build: () => { const f = newFacts(); f.cycleBank = [{ cycle: mkCycle({ netPayout: 3000000 }), bank: mkBank({ deposit: 2675000 }), resultId: "m", method: "utr" }]; return f; } },
    { name: "₹0.50 rounding is ignored", expectHits: 0, build: () => { const f = newFacts(); f.cycleBank = [{ cycle: mkCycle({ netPayout: 3000000 }), bank: mkBank({ deposit: 2999950 }), resultId: "m", method: "utr" }]; return f; } },
  ],
};

const A02: Rule = {
  id: "R-A02", name: "Commission above contract rate", recon: "aggregator", exceptionTypes: ["AGG_EXCESS_COMMISSION"], severity: "high", impactKind: "recoverable",
  description: "Delivered orders charged a commission rate above the contracted rate (beyond 0.05 percentage points). Recoverable amount includes GST on the excess.", params: (c) => ({ swiggyContract: formatBps(c.contractCommissionBps.swiggy), zomatoContract: formatBps(c.contractCommissionBps.zomato), toleranceBps: c.rateTolBps }),
  check: (f) => Array.from(byCycle(f.orderAnomalies.filter((a) => a.kind === "commission")).entries()).map(([cycleId, as]) => {
    const o = as[0].order; const amount = as.reduce((a, x) => a + x.amount, 0);
    return {
      type: "AGG_EXCESS_COMMISSION", title: `${PLAT(o.platform)} ${cycleId}: commission ${formatBps(o.commissionRateBps)} vs contract ${formatBps(Number(as[0].detail.contractBps))}`,
      explanation: `${as.length} delivered orders were charged ${formatBps(o.commissionRateBps)} instead of the contracted ${formatBps(Number(as[0].detail.contractBps))}. Excess commission plus GST is ${inr(amount)}.`, amount,
      outletId: o.outletId, counterparty: `${PLAT(o.platform)} – ${o.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: o.payoutDate, keys: { platform: o.platform, cycleId }, recordIds: [{ side: o.platform, ids: as.map((x) => x.order.id) }],
      matchResultId: null, linkKey: cycleId, primarySource: o.platform, evidence: [{ label: "Orders affected", value: String(as.length) }, { label: "Charged rate", value: formatBps(o.commissionRateBps) }, { label: "Contract rate", value: formatBps(Number(as[0].detail.contractBps)) }, { label: "Excess incl. GST", value: inr(amount) }],
      vars: { platform: PLAT(o.platform), cycle: cycleId, actual: formatBps(o.commissionRateBps), contract: formatBps(Number(as[0].detail.contractBps)), amt: amount },
    } as RuleHit;
  }),
  examples: [
    { name: "25% charged vs 22% contract", expectHits: 1, build: () => { const f = newFacts(); f.orderAnomalies = [{ kind: "commission", order: mkOrder({ commissionRateBps: 2500 }), amount: 1800, detail: { rateBps: 2500, contractBps: 2200 } }]; return f; } },
    { name: "no anomaly", expectHits: 0, build: () => newFacts() },
  ],
};

const A03: Rule = {
  id: "R-A03", name: "TDS u/s 194O rate", recon: "aggregator", exceptionTypes: ["AGG_TDS_RATE"], severity: "medium", impactKind: "recoverable",
  description: "TDS deducted in a cycle differs from the configured rate on the gross taxable value. The rate is configurable because public guidance conflicts (0.1% vs 1%).", params: (c) => ({ tdsRate: formatBps(c.tdsRateBps), tcsRate: formatBps(c.tcsRateBps) }),
  check: (f) => Array.from(byCycle(f.orderAnomalies.filter((a) => a.kind === "tds")).entries()).flatMap(([cycleId, as]) => {
    const amount = as.reduce((a, x) => a + x.amount, 0);
    if (Math.abs(amount) <= f.cfg.amountTolPaise) return [];
    const o = as[0].order; const act = as.reduce((a, x) => a + Number(x.detail.actual), 0); const exp = as.reduce((a, x) => a + Number(x.detail.expected), 0);
    return [{
      type: "AGG_TDS_RATE", title: `${PLAT(o.platform)} ${cycleId}: TDS ${amount > 0 ? "over" : "under"}-deducted by ${inr(Math.abs(amount))}`, explanation: `TDS deducted ${inr(act)} vs ${inr(exp)} expected at ${formatBps(f.cfg.tdsRateBps)} of gross value.`, amount: Math.abs(amount),
      outletId: o.outletId, counterparty: `${PLAT(o.platform)} – ${o.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: o.payoutDate, keys: { platform: o.platform, cycleId }, recordIds: [{ side: o.platform, ids: as.map((x) => x.order.id) }], matchResultId: null, linkKey: cycleId, primarySource: o.platform,
      evidence: [{ label: "TDS deducted", value: inr(act) }, { label: "TDS expected", value: inr(exp) }], vars: { platform: PLAT(o.platform), cycle: cycleId, actual: formatBps(Math.round((act / Math.max(1, exp)) * f.cfg.tdsRateBps)), expected: formatBps(f.cfg.tdsRateBps), amt: Math.abs(amount) },
    } as RuleHit];
  }),
  examples: [
    { name: "1% deducted instead of 0.1%", expectHits: 1, build: () => { const f = newFacts(); f.orderAnomalies = [{ kind: "tds", order: mkOrder(), amount: 450000, detail: { actual: 500000, expected: 50000 } }]; return f; } },
    { name: "within ₹1 tolerance", expectHits: 0, build: () => { const f = newFacts(); f.orderAnomalies = [{ kind: "tds", order: mkOrder(), amount: 20, detail: { actual: 70, expected: 50 } }]; return f; } },
  ],
};

const A04: Rule = {
  id: "R-A04", name: "Refund on delivered order", recon: "aggregator", exceptionTypes: ["AGG_REFUND_ON_DELIVERED"], severity: "medium", impactKind: "recoverable",
  description: "Orders marked delivered that still carry a customer refund deduction.", params: () => ({}),
  check: (f) => Array.from(byCycle(f.orderAnomalies.filter((a) => a.kind === "refund")).entries()).map(([cycleId, as]) => {
    const o = as[0].order; const amount = as.reduce((a, x) => a + x.amount, 0); const ids = as.map((x) => x.order.orderId);
    return {
      type: "AGG_REFUND_ON_DELIVERED", title: `${PLAT(o.platform)} ${cycleId}: ${as.length} delivered orders carry refunds (${inr(amount)})`, explanation: `Orders ${ids.join(", ")} were delivered but were charged refund deductions.`, amount,
      outletId: o.outletId, counterparty: `${PLAT(o.platform)} – ${o.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: o.payoutDate, keys: { platform: o.platform, cycleId }, recordIds: [{ side: o.platform, ids: as.map((x) => x.order.id) }], matchResultId: null, linkKey: cycleId, primarySource: o.platform,
      evidence: as.map((x) => ({ label: `Order ${x.order.orderId}`, value: inr(x.amount), recordId: x.order.id, source: o.platform })), vars: { platform: PLAT(o.platform), cycle: cycleId, n: as.length, orders: ids.join(", "), amt: amount },
    } as RuleHit;
  }),
  examples: [
    { name: "delivered order with refund", expectHits: 1, build: () => { const f = newFacts(); f.orderAnomalies = [{ kind: "refund", order: mkOrder({ refundDeduction: 41200 }), amount: 41200, detail: {} }]; return f; } },
    { name: "none", expectHits: 0, build: () => newFacts() },
  ],
};

const A05: Rule = {
  id: "R-A05", name: "Duplicate order in settlement", recon: "aggregator", exceptionTypes: ["AGG_DUPLICATE_ORDER"], severity: "medium", impactKind: "recoverable",
  description: "The same order id appears more than once in the same platform and outlet report.", params: () => ({}),
  check: (f) => f.orderAnomalies.filter((a) => a.kind === "duplicate").map((a) => ({
    type: "AGG_DUPLICATE_ORDER", title: `${PLAT(a.order.platform)} ${a.order.cycleId}: order ${a.order.orderId} listed twice`, explanation: `Order ${a.order.orderId} is paid ${a.detail.copies} times in the report; the extra line inflates the payout by ${inr(a.amount)}.`, amount: a.amount,
    outletId: a.order.outletId, counterparty: `${PLAT(a.order.platform)} – ${a.order.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: a.order.payoutDate, keys: { platform: a.order.platform, cycleId: a.order.cycleId, orderId: a.order.orderId },
    recordIds: [{ side: a.order.platform, ids: [a.order.id] }], matchResultId: null, linkKey: a.order.cycleId, primarySource: a.order.platform, evidence: [{ label: `Order ${a.order.orderId}`, value: `net ${inr(a.amount)} paid twice`, recordId: a.order.id, source: a.order.platform }],
    vars: { platform: PLAT(a.order.platform), orderId: a.order.orderId, amt: a.amount },
  })),
  examples: [
    { name: "order paid twice", expectHits: 1, build: () => { const f = newFacts(); f.orderAnomalies = [{ kind: "duplicate", order: mkOrder({ id: "swiggy:KOR:1#2" }), amount: 45000, detail: { copies: 2 } }]; return f; } },
    { name: "none", expectHits: 0, build: () => newFacts() },
  ],
};

const A06: Rule = {
  id: "R-A06", name: "Payout delayed beyond SLA", recon: "aggregator", exceptionTypes: ["AGG_PAYOUT_DELAYED"], severity: "low", impactKind: "timing",
  description: "The bank credit arrived later than the expected payout date plus the SLA allowance.", params: (c) => ({ slaDays: c.slaDays }),
  check: (f) => f.cycleBank.filter((x) => x.bank && dayDiff(x.cycle.expectedPayoutDate, x.bank.date) > f.cfg.slaDays).map((x) => {
    const days = dayDiff(x.cycle.expectedPayoutDate, x.bank!.date);
    return {
      type: "AGG_PAYOUT_DELAYED", title: `${PLAT(x.cycle.platform)} ${x.cycle.cycleId}: payout ${days} days late`, explanation: `Expected ${x.cycle.expectedPayoutDate}, credited ${x.bank!.date} (SLA ${f.cfg.slaDays} days). Amount ${inr(x.bank!.deposit)}.`, amount: 0,
      outletId: x.cycle.outletId, counterparty: `${PLAT(x.cycle.platform)} – ${x.cycle.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: x.bank!.date, keys: { platform: x.cycle.platform, cycleId: x.cycle.cycleId },
      recordIds: [{ side: x.cycle.platform, ids: [x.cycle.id] }, { side: "bank", ids: [x.bank!.id] }], matchResultId: x.resultId, linkKey: x.cycle.cycleId, primarySource: "bank",
      evidence: [{ label: "Expected payout date", value: x.cycle.expectedPayoutDate }, { label: "Credited on", value: x.bank!.date }, { label: "Amount", value: inr(x.bank!.deposit) }], vars: { cycle: x.cycle.cycleId, days },
    } as RuleHit;
  }),
  examples: [
    { name: "3 days late", expectHits: 1, build: () => { const f = newFacts(); f.cycleBank = [{ cycle: mkCycle({ expectedPayoutDate: "2026-10-28" }), bank: mkBank({ date: "2026-10-31" }), resultId: "m", method: "utr" }]; return f; } },
    { name: "on the expected date", expectHits: 0, build: () => { const f = newFacts(); f.cycleBank = [{ cycle: mkCycle(), bank: mkBank(), resultId: "m", method: "utr" }]; return f; } },
  ],
};

const noBank = (f: Facts) => (f.hasBank ? f.cycleBank.filter((x) => !x.bank) : []);
const A07: Rule = {
  id: "R-A07", name: "Payout in transit at period end", recon: "aggregator", exceptionTypes: ["AGG_PAYOUT_IN_TRANSIT"], severity: "info", impactKind: "timing",
  description: "A settlement cycle ended in the period but its payout is due after the bank statement ends. Marked expected, not an error.", params: (c) => ({ periodEnd: c.periodEnd }),
  check: (f) => noBank(f).filter((x) => x.cycle.expectedPayoutDate > f.cfg.periodEnd).map((x) => ({
    type: "AGG_PAYOUT_IN_TRANSIT", title: `${PLAT(x.cycle.platform)} ${x.cycle.cycleId}: payout in transit (${inr(x.cycle.netPayout)})`, explanation: `Due on ${x.cycle.expectedPayoutDate}, after the statement period. Carry it as a receivable.`, amount: x.cycle.netPayout,
    outletId: x.cycle.outletId, counterparty: `${PLAT(x.cycle.platform)} – ${x.cycle.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: x.cycle.end, keys: { platform: x.cycle.platform, cycleId: x.cycle.cycleId }, recordIds: [{ side: x.cycle.platform, ids: [x.cycle.id] }], matchResultId: x.resultId,
    linkKey: x.cycle.cycleId, primarySource: x.cycle.platform, defaultStatus: "expected", evidence: [{ label: "Net payout", value: inr(x.cycle.netPayout) }, { label: "Expected on", value: x.cycle.expectedPayoutDate }], vars: { date: x.cycle.expectedPayoutDate, amt: x.cycle.netPayout },
  } as RuleHit)),
  examples: [
    { name: "due after period end", expectHits: 1, build: () => { const f = newFacts(); f.hasBank = true; f.cycleBank = [{ cycle: mkCycle({ expectedPayoutDate: "2026-11-04" }), bank: null, resultId: "m", method: "none" }]; return f; } },
    { name: "overdue is another rule", expectHits: 0, build: () => { const f = newFacts(); f.hasBank = true; f.cycleBank = [{ cycle: mkCycle({ expectedPayoutDate: "2026-10-21" }), bank: null, resultId: "m", method: "none" }]; return f; } },
  ],
};

const A08: Rule = {
  id: "R-A08", name: "Payout missing", recon: "aggregator", exceptionTypes: ["AGG_PAYOUT_MISSING"], severity: "high", impactKind: "cash_at_risk",
  description: "A cycle's payout was due within the period but no matching bank credit exists.", params: () => ({}),
  check: (f) => noBank(f).filter((x) => x.cycle.expectedPayoutDate <= f.cfg.periodEnd).map((x) => ({
    type: "AGG_PAYOUT_MISSING", title: `${PLAT(x.cycle.platform)} ${x.cycle.cycleId}: payout of ${inr(x.cycle.netPayout)} not received`, explanation: `The report shows a net payout of ${inr(x.cycle.netPayout)} due ${x.cycle.expectedPayoutDate}, but no bank credit was found.`, amount: x.cycle.netPayout,
    outletId: x.cycle.outletId, counterparty: `${PLAT(x.cycle.platform)} – ${x.cycle.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: x.cycle.expectedPayoutDate, keys: { platform: x.cycle.platform, cycleId: x.cycle.cycleId }, recordIds: [{ side: x.cycle.platform, ids: [x.cycle.id] }], matchResultId: x.resultId,
    linkKey: x.cycle.cycleId, primarySource: x.cycle.platform, evidence: [{ label: "Net payout", value: inr(x.cycle.netPayout) }, { label: "Due on", value: x.cycle.expectedPayoutDate }], vars: { cycle: x.cycle.cycleId, amt: x.cycle.netPayout, date: x.cycle.expectedPayoutDate },
  } as RuleHit)),
  examples: [
    { name: "overdue payout with no credit", expectHits: 1, build: () => { const f = newFacts(); f.hasBank = true; f.cycleBank = [{ cycle: mkCycle({ expectedPayoutDate: "2026-10-21" }), bank: null, resultId: "m", method: "none" }]; return f; } },
    { name: "credit present", expectHits: 0, build: () => { const f = newFacts(); f.hasBank = true; f.cycleBank = [{ cycle: mkCycle(), bank: mkBank(), resultId: "m", method: "utr" }]; return f; } },
  ],
};

const A09: Rule = {
  id: "R-A09", name: "Settlement arithmetic", recon: "aggregator", exceptionTypes: ["AGG_SETTLEMENT_ARITHMETIC"], severity: "medium", impactKind: "recoverable",
  description: "Net payout on an order does not equal gross minus the listed deductions (beyond ₹0.05).", params: (c) => ({ tolerance: formatINR(c.settlementArithTolPaise) }),
  check: (f) => Array.from(byCycle(f.orderAnomalies.filter((a) => a.kind === "arith")).entries()).map(([cycleId, as]) => {
    const o = as[0].order; const amount = as.reduce((a, x) => a + x.amount, 0);
    return {
      type: "AGG_SETTLEMENT_ARITHMETIC", title: `${PLAT(o.platform)} ${cycleId}: ${as.length} orders do not add up (${inr(amount)})`, explanation: "Net payable differs from gross minus deductions on these orders.", amount, outletId: o.outletId,
      counterparty: `${PLAT(o.platform)} – ${o.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: o.payoutDate, keys: { platform: o.platform, cycleId }, recordIds: [{ side: o.platform, ids: as.map((x) => x.order.id) }], matchResultId: null, linkKey: cycleId, primarySource: o.platform,
      evidence: as.slice(0, 5).map((x) => ({ label: `Order ${x.order.orderId}`, value: `stated ${inr(Number(x.detail.stated))} vs ${inr(Number(x.detail.recomputed))}`, recordId: x.order.id, source: o.platform })), vars: { cycle: cycleId, amt: amount },
    } as RuleHit;
  }),
  examples: [
    { name: "net off by ₹5", expectHits: 1, build: () => { const f = newFacts(); f.orderAnomalies = [{ kind: "arith", order: mkOrder(), amount: 500, detail: { stated: 100, recomputed: 600 } }]; return f; } },
    { name: "none", expectHits: 0, build: () => newFacts() },
  ],
};

const A10: Rule = {
  id: "R-A10", name: "Tally journal vs settlement report", recon: "aggregator", exceptionTypes: ["BOOKS_SETTLEMENT_MISMATCH"], severity: "medium", impactKind: "books_correction",
  description: "The weekly settlement journal in Tally differs from the report's gross sales or net receivable.", params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => f.cycleJournal.filter((x) => x.journal && Math.abs(x.cycle.netPayout - x.journal.amount) > f.cfg.amountTolPaise).map((x) => {
    const d = Math.abs(x.cycle.netPayout - x.journal!.amount);
    return {
      type: "BOOKS_SETTLEMENT_MISMATCH", title: `${PLAT(x.cycle.platform)} ${x.cycle.cycleId}: Tally journal differs by ${inr(d)}`, explanation: `Report net ${inr(x.cycle.netPayout)} vs journal ${inr(x.journal!.amount)}.`, amount: d, outletId: x.cycle.outletId,
      counterparty: `${PLAT(x.cycle.platform)} – ${x.cycle.outletId === "KOR" ? "Koramangala" : "Indiranagar"}`, date: x.journal!.date, keys: { platform: x.cycle.platform, cycleId: x.cycle.cycleId }, recordIds: [{ side: x.cycle.platform, ids: [x.cycle.id] }, { side: "tally", ids: [x.journal!.id] }],
      matchResultId: x.resultId, linkKey: x.cycle.cycleId, primarySource: "tally", evidence: [{ label: "Settlement report", value: inr(x.cycle.netPayout) }, { label: `Journal ${x.journal!.voucherNo}`, value: inr(x.journal!.amount) }], vars: { cycle: x.cycle.cycleId, amt: d },
    } as RuleHit;
  }),
  examples: [
    { name: "journal ₹500 off", expectHits: 1, build: () => { const f = newFacts(); f.cycleJournal = [{ cycle: mkCycle(), journal: mkEntry({ amount: 37504 + 50000 }), resultId: "m" }]; return f; } },
    { name: "journal matches", expectHits: 0, build: () => { const f = newFacts(); f.cycleJournal = [{ cycle: mkCycle(), journal: mkEntry({ amount: 37504 }), resultId: "m" }]; return f; } },
  ],
};

// ---------------------------------------------------------------- bank <-> books rules
const B01: Rule = {
  id: "R-B01", name: "Bank credit not in books", recon: "aggregator", exceptionTypes: ["BANK_CREDIT_NOT_IN_BOOKS"], severity: "medium", impactKind: "books_correction",
  description: "A bank credit has no receipt voucher in Tally.", params: () => ({}),
  check: (f) => f.bankOrphans.filter((b) => b.deposit > 0).map((b) => ({
    type: "BANK_CREDIT_NOT_IN_BOOKS", title: `Bank credit of ${inr(b.deposit)} on ${b.date} not booked`, explanation: `${b.narration}`, amount: b.deposit, outletId: outletKey(b.outletId),
    counterparty: b.platform ? `${PLAT(b.platform)}${b.outletId ? ` – ${b.outletId === "KOR" ? "Koramangala" : "Indiranagar"}` : ""}` : b.narration.slice(0, 40), date: b.date, keys: { utr: b.utr ?? `${b.date}|${b.deposit}` },
    recordIds: [{ side: "bank", ids: [b.id] }], matchResultId: null, linkKey: b.utr ?? undefined, primarySource: "bank", evidence: [{ label: "Bank narration", value: b.narration, recordId: b.id, source: "bank" }, { label: "Amount", value: inr(b.deposit) }],
    vars: { amt: b.deposit, party: b.platform ? PLAT(b.platform) : "the payer", utr: b.utr ?? "" },
  })),
  examples: [
    { name: "credit with no receipt", expectHits: 1, build: () => { const f = newFacts(); f.bankOrphans = [mkBank()]; return f; } },
    { name: "debit orphan is another rule", expectHits: 0, build: () => { const f = newFacts(); f.bankOrphans = [mkBank({ deposit: 0, withdrawal: 5000 })]; return f; } },
  ],
};

const B02: Rule = {
  id: "R-B02", name: "Receipt in books not in bank", recon: "aggregator", exceptionTypes: ["BOOKS_RECEIPT_NOT_IN_BANK"], severity: "high", impactKind: "cash_at_risk",
  description: "A receipt voucher dated inside the statement period has no bank credit.", params: () => ({}),
  check: (f) => f.entryOrphans.filter((e) => e.voucherType === "Receipt").map((e) => ({
    type: "BOOKS_RECEIPT_NOT_IN_BANK", title: `Receipt ${e.voucherNo} (${inr(e.amount)}) has no bank credit`, explanation: `${e.partyLedger}: "${e.narration}". The money was booked as received but never reached the bank.`, amount: e.amount, outletId: outletKey(e.outletId),
    counterparty: e.partyLedger, date: e.date, keys: { voucherNo: e.voucherNo }, recordIds: [{ side: "tally", ids: [e.id] }], matchResultId: null, primarySource: "tally",
    evidence: [{ label: `Voucher ${e.voucherNo}`, value: `${e.date} · ${inr(e.amount)} · ${e.narration}`, recordId: e.id, source: "tally" }], vars: { vch: e.voucherNo, amt: e.amount },
  })),
  examples: [
    { name: "receipt without bank credit", expectHits: 1, build: () => { const f = newFacts(); f.entryOrphans = [mkEntry({ voucherType: "Receipt", voucherNo: "R-0457" })]; return f; } },
    { name: "payment orphan is another rule", expectHits: 0, build: () => { const f = newFacts(); f.entryOrphans = [mkEntry({ voucherType: "Payment" })]; return f; } },
  ],
};

const B03: Rule = {
  id: "R-B03", name: "Receipt amount differs from bank", recon: "aggregator", exceptionTypes: ["BOOKS_BANK_AMOUNT_MISMATCH"], severity: "medium", impactKind: "books_correction",
  description: "A Tally voucher and its bank transaction (same UTR) differ in amount beyond the tolerance, often a digit transposition.", params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => f.bankPairs.filter((p) => Math.abs((p.bank.deposit || p.bank.withdrawal) - p.entryAmount) > f.cfg.amountTolPaise).map((p) => {
    const bankAmt = p.bank.deposit || p.bank.withdrawal; const d = Math.abs(bankAmt - p.entryAmount);
    return {
      type: "BOOKS_BANK_AMOUNT_MISMATCH", title: `${p.entry.voucherNo}: books ${inr(p.entryAmount)} vs bank ${inr(bankAmt)}`, explanation: `The voucher and the bank transaction share a reference but differ by ${inr(d)}.`, amount: d, outletId: outletKey(p.entry.outletId ?? p.bank.outletId),
      counterparty: p.entry.partyLedger, date: p.bank.date, keys: { utr: p.bank.utr ?? p.entry.utr ?? "" }, recordIds: [{ side: "bank", ids: [p.bank.id] }, { side: "tally", ids: [p.entry.id] }], matchResultId: p.resultId, linkKey: p.bank.utr ?? undefined, primarySource: "tally",
      evidence: [{ label: "Bank", value: `${inr(bankAmt)} on ${p.bank.date}`, recordId: p.bank.id, source: "bank" }, { label: `Tally ${p.entry.voucherNo}`, value: inr(p.entryAmount), recordId: p.entry.id, source: "tally" }], vars: { vch: p.entry.voucherNo, booksAmt: p.entryAmount, bankAmt },
    } as RuleHit;
  }),
  examples: [
    { name: "digits transposed", expectHits: 1, build: () => { const f = newFacts(); f.bankPairs = [{ bank: mkBank({ deposit: 4172350 }), entry: mkEntry({ voucherType: "Receipt", voucherNo: "R-1" }), entryAmount: 4172350 - 3600, resultId: "m", method: "utr" }]; return f; } },
    { name: "equal amounts", expectHits: 0, build: () => { const f = newFacts(); f.bankPairs = [{ bank: mkBank(), entry: mkEntry({ voucherType: "Receipt" }), entryAmount: 37504, resultId: "m", method: "utr" }]; return f; } },
  ],
};

const B04: Rule = {
  id: "R-B04", name: "Payments not matched to bank", recon: "aggregator", exceptionTypes: ["BANK_DEBIT_NOT_IN_BOOKS", "BOOKS_PAYMENT_NOT_IN_BANK"], severity: "medium", impactKind: "books_correction",
  description: "A bank debit has no payment voucher, or a Tally payment has no bank debit.", params: () => ({}),
  check: (f) => [
    ...f.bankOrphans.filter((b) => b.withdrawal > 0).map((b) => ({
      type: "BANK_DEBIT_NOT_IN_BOOKS", title: `Bank debit of ${inr(b.withdrawal)} on ${b.date} not booked`, explanation: b.narration, amount: b.withdrawal, outletId: "COMPANY", counterparty: b.narration.slice(0, 40), date: b.date, keys: { utr: b.utr ?? `${b.date}|${b.withdrawal}` },
      recordIds: [{ side: "bank", ids: [b.id] }], matchResultId: null, primarySource: "bank", evidence: [{ label: "Bank narration", value: b.narration, recordId: b.id, source: "bank" }], vars: { amt: b.withdrawal, narration: b.narration.slice(0, 40) },
    } as RuleHit)),
    ...f.entryOrphans.filter((e) => e.voucherType === "Payment").map((e) => ({
      type: "BOOKS_PAYMENT_NOT_IN_BANK", title: `Payment ${e.voucherNo} (${inr(e.amount)}) not in bank`, explanation: `${e.partyLedger}: ${e.narration}`, amount: e.amount, outletId: outletKey(e.outletId), counterparty: e.partyLedger, date: e.date, keys: { voucherNo: e.voucherNo },
      recordIds: [{ side: "tally", ids: [e.id] }], matchResultId: null, primarySource: "tally", evidence: [{ label: `Voucher ${e.voucherNo}`, value: `${e.date} · ${inr(e.amount)}`, recordId: e.id, source: "tally" }], vars: { vch: e.voucherNo, amt: e.amount },
    } as RuleHit)),
  ],
  examples: [
    { name: "bank debit not booked", expectHits: 1, build: () => { const f = newFacts(); f.bankOrphans = [mkBank({ deposit: 0, withdrawal: 9000 })]; return f; } },
    { name: "credit orphan is another rule", expectHits: 0, build: () => { const f = newFacts(); f.bankOrphans = [mkBank()]; return f; } },
  ],
};

// ---------------------------------------------------------------- GST rules
const totalTax = (g: { igst: number; cgst: number; sgst: number }) => g.igst + g.cgst + g.sgst;
const G01: Rule = {
  id: "R-G01", name: "ITC in books but not in GSTR-2B", recon: "gst", exceptionTypes: ["GST_ITC_MISSING_IN_2B"], severity: "high", impactKind: "itc_at_risk",
  description: "Input GST booked in Tally for an invoice that does not appear in GSTR-2B (the supplier has not filed). Do not claim it until it appears.", params: (c) => ({ gstr3bDue: c.gstr3bDue }),
  check: (f) => f.gstBooksOrphans.map((b) => ({
    type: "GST_ITC_MISSING_IN_2B", title: `${b.supplierName}: ${b.invoiceNo} (GST ${inr(totalTax(b))}) missing in GSTR-2B`, explanation: `Booked in Tally with input GST ${inr(totalTax(b))}, but the supplier has not reported it, so ITC is not yet claimable.`, amount: totalTax(b),
    outletId: outletKey(b.outletId), counterparty: b.supplierName, date: b.invoiceDate, keys: { gstin: b.supplierGstin, invoiceNoNorm: b.invoiceNoNorm }, recordIds: [{ side: "tally", ids: b.ledgerEntryIds ?? [b.id] }], matchResultId: null,
    linkKey: `${VENDORS.find((v) => v.gstin === b.supplierGstin)?.key ?? b.supplierGstin}|${b.invoiceNoNorm}`, primarySource: "tally", evidence: [{ label: "Tally", value: `${b.invoiceNo} · taxable ${inr(b.taxable)} · GST ${inr(totalTax(b))}`, source: "tally" }],
    vars: { vendor: b.supplierName, inv: b.invoiceNo, amt: totalTax(b) },
  })),
  examples: [
    { name: "invoice missing in 2B", expectHits: 1, build: () => { const f = newFacts(); f.gstBooksOrphans = [mkGst({ source: "tally" })]; return f; } },
    { name: "none", expectHits: 0, build: () => newFacts() },
  ],
};

const G02: Rule = {
  id: "R-G02", name: "Invoice in GSTR-2B not in books", recon: "gst", exceptionTypes: ["GST_2B_NOT_IN_BOOKS"], severity: "medium", impactKind: "itc_at_risk",
  description: "An invoice with available ITC in GSTR-2B has no input-GST entry in Tally. Severity rises to high above ₹10,000.", params: (c) => ({ gstr3bDue: c.gstr3bDue }),
  check: (f) => f.gst2bOrphans.filter((t) => t.itcAvailable).map((t) => ({
    type: "GST_2B_NOT_IN_BOOKS", title: `${t.supplierName}: ${t.invoiceNo} in GSTR-2B but not in books`, explanation: `GSTR-2B offers ITC of ${inr(totalTax(t))}, which is lost unless the invoice is booked with input GST.`, amount: totalTax(t), severity: totalTax(t) > 1000000 ? "high" : "medium",
    outletId: "COMPANY", counterparty: t.supplierName, date: t.invoiceDate, keys: { gstin: t.supplierGstin, invoiceNoNorm: t.invoiceNoNorm }, recordIds: [{ side: "gstr2b", ids: [t.id] }], matchResultId: null,
    linkKey: `${VENDORS.find((v) => v.gstin === t.supplierGstin)?.key ?? t.supplierGstin}|${t.invoiceNoNorm}`, primarySource: "gstr2b", evidence: [{ label: "GSTR-2B", value: `${t.invoiceNo} · taxable ${inr(t.taxable)} · GST ${inr(totalTax(t))}`, recordId: t.id, source: "gstr2b" }],
    vars: { inv: t.invoiceNo, supplier: t.supplierName, amt: totalTax(t) },
  })),
  examples: [
    { name: "2B invoice not booked", expectHits: 1, build: () => { const f = newFacts(); f.gst2bOrphans = [mkGst()]; return f; } },
    { name: "ITC not available", expectHits: 0, build: () => { const f = newFacts(); f.gst2bOrphans = [mkGst({ itcAvailable: false })]; return f; } },
  ],
};

const G03: Rule = {
  id: "R-G03", name: "GST value mismatch", recon: "gst", exceptionTypes: ["GST_VALUE_MISMATCH"], severity: "medium", impactKind: "itc_at_risk",
  description: "The same invoice has different taxable value or tax in Tally and GSTR-2B (beyond ₹1 per field).", params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => f.gstPairs.filter((p) => p.diffs.some((d) => Math.abs(d.books - d.twoB) > f.cfg.amountTolPaise)).map((p) => {
    const bt = totalTax(p.books); const tt = totalTax(p.twoB); const amount = Math.abs(bt - tt) || Math.abs(p.books.taxable - p.twoB.taxable);
    return {
      type: "GST_VALUE_MISMATCH", title: `${p.twoB.supplierName}: ${p.twoB.invoiceNo} tax differs by ${inr(amount)}`, explanation: `Books tax ${inr(bt)} vs GSTR-2B ${inr(tt)}.`, amount, outletId: outletKey(p.books.outletId), counterparty: p.twoB.supplierName, date: p.twoB.invoiceDate,
      keys: { gstin: p.twoB.supplierGstin, invoiceNoNorm: p.twoB.invoiceNoNorm }, recordIds: [{ side: "tally", ids: p.books.ledgerEntryIds ?? [p.books.id] }, { side: "gstr2b", ids: [p.twoB.id] }], matchResultId: p.resultId,
      linkKey: `${VENDORS.find((v) => v.gstin === p.twoB.supplierGstin)?.key ?? p.twoB.supplierGstin}|${p.twoB.invoiceNoNorm}`, primarySource: "gstr2b",
      evidence: [{ label: "Tally tax", value: `CGST ${inr(p.books.cgst)} · SGST ${inr(p.books.sgst)} · IGST ${inr(p.books.igst)}`, source: "tally" }, { label: "GSTR-2B tax", value: `CGST ${inr(p.twoB.cgst)} · SGST ${inr(p.twoB.sgst)} · IGST ${inr(p.twoB.igst)}`, source: "gstr2b" }],
      vars: { inv: p.twoB.invoiceNo, booksTax: bt, twoBTax: tt },
    } as RuleHit;
  }),
  examples: [
    { name: "tax ₹710 vs ₹1,704", expectHits: 1, build: () => { const f = newFacts(); const b = mkGst({ source: "tally", cgst: 35500, sgst: 35500 }); const t = mkGst(); f.gstPairs = [{ books: b, twoB: t, method: "exact", resultId: "m", suggested: false, diffs: [{ field: "cgst", books: b.cgst, twoB: t.cgst }, { field: "sgst", books: b.sgst, twoB: t.sgst }] }]; return f; } },
    { name: "₹0.40 rounding is ignored", expectHits: 0, build: () => { const f = newFacts(); const b = mkGst({ source: "tally", cgst: 85160 }); const t = mkGst(); f.gstPairs = [{ books: b, twoB: t, method: "exact", resultId: "m", suggested: false, diffs: [{ field: "cgst", books: b.cgst, twoB: t.cgst }] }]; return f; } },
  ],
};

const G04: Rule = {
  id: "R-G04", name: "Invoice number differs (suggested match)", recon: "gst", exceptionTypes: ["GST_INVOICE_NO_SUGGESTED"], severity: "low", impactKind: "none",
  description: "Books and GSTR-2B agree on supplier GSTIN and amounts but the invoice numbers differ; the books reference should be aligned so ITC matching works.", params: () => ({}),
  check: (f) => f.gstPairs.filter((p) => p.suggested).map((p) => ({
    type: "GST_INVOICE_NO_SUGGESTED", title: `${p.twoB.supplierName}: bill ref '${p.books.invoiceNo}' should be '${p.twoB.invoiceNo}'`, explanation: "Same GSTIN, same amounts, different invoice number.", amount: 0, outletId: outletKey(p.books.outletId), counterparty: p.twoB.supplierName, date: p.twoB.invoiceDate,
    keys: { gstin: p.twoB.supplierGstin, invoiceNoNorm: p.twoB.invoiceNoNorm }, recordIds: [{ side: "tally", ids: p.books.ledgerEntryIds ?? [p.books.id] }, { side: "gstr2b", ids: [p.twoB.id] }], matchResultId: p.resultId, primarySource: "tally",
    evidence: [{ label: "Tally bill ref", value: p.books.invoiceNo, source: "tally" }, { label: "GSTR-2B invoice no", value: p.twoB.invoiceNo, source: "gstr2b" }], vars: { booksNo: p.books.invoiceNo, gstNo: p.twoB.invoiceNo },
  })),
  examples: [
    { name: "SR-778 vs SRT/0778/25-26", expectHits: 1, build: () => { const f = newFacts(); f.gstPairs = [{ books: mkGst({ source: "tally", invoiceNo: "SR-778", invoiceNoNorm: "SR778" }), twoB: mkGst({ invoiceNo: "SRT/0778/25-26", invoiceNoNorm: "SRT778" }), method: "fuzzy", resultId: "m", suggested: true, diffs: [] }]; return f; } },
    { name: "exact match", expectHits: 0, build: () => { const f = newFacts(); f.gstPairs = [{ books: mkGst({ source: "tally" }), twoB: mkGst(), method: "exact", resultId: "m", suggested: false, diffs: [] }]; return f; } },
  ],
};

const G05: Rule = {
  id: "R-G05", name: "Invalid supplier GSTIN", recon: "gst", exceptionTypes: ["GST_INVALID_GSTIN"], severity: "low", impactKind: "none",
  description: "A supplier GSTIN booked in Tally fails the format or checksum test.", params: () => ({}),
  check: (f) => f.gstInvalid.map((b) => ({
    type: "GST_INVALID_GSTIN", title: `${b.supplierName}: GSTIN ${b.supplierGstin} looks invalid`, explanation: "The GSTIN fails the 15-character format or check-digit validation.", amount: 0, outletId: outletKey(b.outletId), counterparty: b.supplierName, date: b.invoiceDate, keys: { gstin: b.supplierGstin },
    recordIds: [{ side: "tally", ids: b.ledgerEntryIds ?? [b.id] }], matchResultId: null, primarySource: "tally", evidence: [{ label: "GSTIN", value: b.supplierGstin, source: "tally" }], vars: { gstin: b.supplierGstin, party: b.supplierName },
  })),
  examples: [
    { name: "bad checksum", expectHits: 1, build: () => { const f = newFacts(); f.gstInvalid = [mkGst({ source: "tally", supplierGstin: "29AAHFS4567P1Z0" })]; return f; } },
    { name: "none", expectHits: 0, build: () => newFacts() },
  ],
};

const T01: Rule = {
  id: "R-T01", name: "Rounding tolerance (meta)", recon: "vendor", exceptionTypes: [], severity: "info", impactKind: "none",
  description: "Meta rule: differences within the ₹1 tolerance never raise exceptions in the vendor, payout or GST checks. Examples only.", params: (c) => ({ amountTolerance: formatINR(c.amountTolPaise) }),
  check: (f) => [...V04.check(f), ...A01.check(f), ...G03.check(f)],
  examples: [
    { name: "₹0.40 differences raise nothing", expectHits: 0, build: () => {
      const f = newFacts();
      f.vendorPairs = [{ entry: mkEntry({ amount: 944100 }), line: mkLine({ debit: 944060 }), method: "exact", resultId: "m", diff: -40, kind: "invoice" }];
      f.cycleBank = [{ cycle: mkCycle({ netPayout: 3000000 }), bank: mkBank({ deposit: 2999960 }), resultId: "m", method: "utr" }];
      const b = mkGst({ source: "tally", cgst: 85160 }); const t = mkGst();
      f.gstPairs = [{ books: b, twoB: t, method: "exact", resultId: "m", suggested: false, diffs: [{ field: "cgst", books: b.cgst, twoB: t.cgst }] }];
      return f;
    } },
  ],
};

export const REGISTRY: Rule[] = [V01, V02, V03, V04, V05, V06, A01, A02, A03, A04, A05, A06, A07, A08, A09, A10, B01, B02, B03, B04, G01, G02, G03, G04, G05, T01];
export type { Severity, ImpactKind, ExceptionType };
