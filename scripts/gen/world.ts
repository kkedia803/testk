// Ground-truth world for the synthetic dataset (October 2026, Saffron Spoon Hospitality, 2 outlets).
// Fully deterministic given the seed. Aggregator report column layouts are SIMULATED (official formats are not public).
import { createRng } from "./rng";
import { COMPANY, OUTLETS, PLATFORMS, VENDORS, outletById, type VendorConfig } from "../../lib/config/entity";
import { CONTRACTS } from "../../lib/config/contracts";
import { DEFAULT_RULES_CONFIG } from "../../lib/config/rules-config";
import { addDays, dayDiff, isoWeek, mondayOf, weekday } from "../../lib/domain/dates";
import { mulBps } from "../../lib/domain/money";
import { normInvoiceNo } from "../../lib/domain/normalise";
import type {
  ISODate, LedgerLine, OutletId, Paise, Platform, SettlementRecord, VendorDocType, VoucherType, Severity, ImpactKind, ExceptionType,
} from "../../lib/domain/types";

export const SEED = 20261031;
const R = (rupees: number): Paise => Math.round(rupees * 100);
const pad2 = (n: number) => String(n).padStart(2, "0");
const ref = { fileId: "gen", fileName: "" };

// ---------- types ----------
export interface BankRow { date: ISODate; narration: string; ref: string; withdrawal: Paise; deposit: Paise; seq: number; balance?: Paise }
export interface TallyVoucher {
  date: ISODate; type: VoucherType; no: string; party: string; partyDrCr: "Dr" | "Cr"; partyAmount: Paise;
  lines: LedgerLine[]; narration: string; costCentre: OutletId | null; billRef: string; gstin: string; touchesBank: boolean;
}
export interface StmtLine {
  date: ISODate | null; docNo: string | null; type: VendorDocType; description: string; debit: Paise; credit: Paise; balance: Paise;
  shipTo: OutletId | null; taxable?: Paise; gst?: Paise; total?: Paise;
}
export interface VendorInv {
  vendorKey: string; n: number; date: ISODate; docStmt: string; docTally: string; ship: OutletId; rateBps: number;
  taxable: Paise; gst: Paise; total: Paise; // vendor's true figures
  booksTotal: Paise; booksTaxable: Paise; booksGst: Paise; // what Tally booked
  inBooks: boolean; in2b: boolean; dupInBooks: boolean;
}
export interface PaymentGT { vendorKey: string; date: ISODate; amount: Paise; utr: string; onStatement: boolean }
export interface Gst2bRow {
  gstin: string; name: string; invoiceNo: string; date: ISODate; value: Paise; taxable: Paise; igst: Paise; cgst: Paise; sgst: Paise; cess: Paise;
}
export interface CycleGT {
  platform: Platform; outletId: OutletId; cycleId: string; week: number; start: ISODate; end: ISODate; payoutDate: ISODate; utr: string;
  orders: SettlementRecord[]; net: Paise; bankDate: ISODate | null; bankAmount: Paise | null;
}
export interface Plant {
  id: string; type: ExceptionType; outletId: OutletId | "COMPANY"; keys: Record<string, string>; impactPaise: Paise; severity: Severity;
  impactKind: ImpactKind; afterCorrection: boolean; description: string; expectedStatus?: "expected";
}
export interface NegControl { id: string; description: string }
export interface World {
  orders: SettlementRecord[]; cycles: CycleGT[]; bank: BankRow[]; tally: TallyVoucher[]; vendorInvoices: VendorInv[];
  payments: PaymentGT[]; statements: Record<string, StmtLine[]>; cnLines: StmtLine[]; gst2b: Gst2bRow[]; plants: Plant[]; controls: NegControl[];
  bankOpening: Paise; bankClosing: Paise;
}

// ---------- calendar ----------
const CYCLE_DEFS = [
  { week: 40, start: "2026-10-01", end: "2026-10-04" },
  { week: 41, start: "2026-10-05", end: "2026-10-11" },
  { week: 42, start: "2026-10-12", end: "2026-10-18" },
  { week: 43, start: "2026-10-19", end: "2026-10-25" },
  { week: 44, start: "2026-10-26", end: "2026-10-31" },
];
const payoutFor = (platform: Platform, start: ISODate): ISODate => addDays(mondayOf(start), 7 + PLATFORMS[platform].payoutWeekday);
const cycleIdOf = (platform: Platform, outlet: OutletId, week: number) => `${PLATFORMS[platform].cycleCode}-${outlet}-2026W${week}`;
const doy = (d: ISODate) => dayDiff("2026-01-01", d) + 1;
const WD_FACTOR = [0.9, 0.9, 0.9, 0.9, 1.15, 1.3, 1.3];

// ---------- order pricing ----------
export function priceOrder(
  platform: Platform, base: { item: Paise; pkg: Paise; rd: Paise; pd: Paise; cancelled: boolean },
  ov: { rateBps?: number; tdsBps?: number } = {},
): Pick<SettlementRecord, "customerGst95" | "commissionRateBps" | "commission" | "commissionGst" | "pgCharges" | "platformFee" | "tds" | "tcs"> & { base: Paise } {
  const c = CONTRACTS[platform];
  if (base.cancelled) {
    return { base: 0, customerGst95: 0, commissionRateBps: ov.rateBps ?? c.commissionBps, commission: 0, commissionGst: 0, pgCharges: 0, platformFee: 0, tds: 0, tcs: 0 };
  }
  const b = base.item + base.pkg - base.rd;
  const gst95 = Math.round((base.item + base.pkg - base.rd - base.pd) * 0.05);
  const payable = base.item + base.pkg - base.rd - base.pd + gst95;
  const rate = ov.rateBps ?? c.commissionBps;
  const commission = mulBps(b, rate);
  const pg = mulBps(payable, c.pgBps);
  const fee = c.platformFeePaise;
  const gst = mulBps(commission + pg + fee, c.gstOnFeesBps);
  const tds = mulBps(b, ov.tdsBps ?? DEFAULT_RULES_CONFIG.tdsRateBps);
  return { base: b, customerGst95: gst95, commissionRateBps: rate, commission, commissionGst: gst, pgCharges: pg, platformFee: fee, tds, tcs: 0 };
}

export const orderGross = (o: SettlementRecord): Paise => (o.status === "cancelled" ? 0 : o.itemTotal + o.packaging - o.restaurantDiscount);
export function recomputeNet(o: SettlementRecord): void {
  o.netPayout = orderGross(o) - o.commission - o.commissionGst - o.pgCharges - o.platformFee - o.adSpend - o.penalties - o.refundDeduction - o.otherAdjustments - o.tds - o.tcs;
}

function transposeRupees(p: Paise): Paise {
  const rupees = String(Math.floor(p / 100));
  const paise = p % 100;
  const a = rupees.split("");
  for (let i = a.length - 2; i >= 0; i--) {
    if (a[i] !== a[i + 1]) {
      [a[i], a[i + 1]] = [a[i + 1], a[i]];
      return Number(a.join("")) * 100 + paise;
    }
  }
  return p + 900;
}

export function buildWorld(): World {
  const rng = createRng(SEED);
  const plants: Plant[] = [];
  const controls: NegControl[] = [];

  // ======================= 1. ORDERS & CYCLES =======================
  const orders: SettlementRecord[] = [];
  const usedIds = new Set<string>();
  const newOrderId = (platform: Platform) => {
    for (;;) {
      const id = platform === "swiggy" ? `5${rng.digits(11)}` : `7${rng.digits(9)}`;
      if (!usedIds.has(id)) { usedIds.add(id); return id; }
    }
  };
  for (const outlet of OUTLETS) {
    for (const platform of ["swiggy", "zomato"] as Platform[]) {
      const perDay = platform === "swiggy" ? outlet.swiggyPerDay : outlet.zomatoPerDay;
      const platformOutletId = platform === "swiggy" ? outlet.swiggyRestId : outlet.zomatoResId;
      for (let d = 1; d <= 31; d++) {
        const date = `2026-10-${pad2(d)}`;
        const n = Math.max(3, Math.round(perDay * WD_FACTOR[weekday(date)] * (1 + (rng.next() - 0.5) * 0.3)));
        const def = CYCLE_DEFS.find((c) => date >= c.start && date <= c.end)!;
        for (let i = 0; i < n; i++) {
          const item = R(Math.min(1400, Math.max(120, Math.round(rng.normal(outlet.aovRupees - 20, 140)))));
          const pkg = R(rng.int(10, 30));
          const hasRd = rng.chance(0.3);
          const rd = hasRd ? Math.min(Math.round(item * 0.15), 10000) : 0;
          const pd = rng.chance(0.2) ? R(rng.int(20, 80)) : 0;
          const cancelled = rng.chance(0.015);
          const pr = priceOrder(platform, { item, pkg, rd, pd, cancelled });
          const rec: SettlementRecord = {
            id: "", source: platform, platform, outletId: outlet.id, platformOutletId,
            cycleId: cycleIdOf(platform, outlet.id, def.week), cycleStart: def.start, cycleEnd: def.end, payoutDate: payoutFor(platform, def.start),
            utr: null, orderId: newOrderId(platform), orderDate: date, status: cancelled ? "cancelled" : "delivered",
            itemTotal: cancelled ? 0 : item, packaging: cancelled ? 0 : pkg, restaurantDiscount: cancelled ? 0 : rd, platformDiscount: cancelled ? 0 : pd,
            customerGst95: pr.customerGst95, commissionRateBps: pr.commissionRateBps, commission: pr.commission, commissionGst: pr.commissionGst,
            pgCharges: pr.pgCharges, platformFee: pr.platformFee, adSpend: 0, penalties: 0, refundDeduction: 0, otherAdjustments: 0, tds: pr.tds, tcs: pr.tcs,
            netPayout: 0, ref,
          };
          rec.id = `${platform}:${outlet.id}:${rec.orderId}`;
          orders.push(rec);
        }
      }
    }
  }
  // ad spend on the first delivered order of each cycle
  for (const outlet of OUTLETS) {
    for (const platform of ["swiggy", "zomato"] as Platform[]) {
      const weekly = CONTRACTS[platform].adSpendPerCyclePaise[outlet.id];
      if (!weekly) continue;
      for (const def of CYCLE_DEFS) {
        const first = orders.find((o) => o.platform === platform && o.outletId === outlet.id && o.cycleStart === def.start && o.status === "delivered");
        if (first) first.adSpend = weekly;
      }
    }
  }
  orders.forEach(recomputeNet);

  const findCycleOrders = (platform: Platform, outlet: OutletId, week: number) => orders.filter((o) => o.cycleId === cycleIdOf(platform, outlet, week));

  // ---- aggregator plants ----
  // A2: Swiggy IND W42 charged 25% instead of 22%
  {
    const os = findCycleOrders("swiggy", "IND", 42).filter((o) => o.status === "delivered");
    let diff = 0;
    for (const o of os) {
      const before = o.commission + o.commissionGst;
      const pr = priceOrder("swiggy", { item: o.itemTotal, pkg: o.packaging, rd: o.restaurantDiscount, pd: o.platformDiscount, cancelled: false }, { rateBps: 2500 });
      o.commissionRateBps = 2500; o.commission = pr.commission; o.commissionGst = pr.commissionGst; recomputeNet(o);
      diff += o.commission + o.commissionGst - before;
    }
    plants.push({ id: "A2", type: "AGG_EXCESS_COMMISSION", outletId: "IND", keys: { platform: "swiggy", cycleId: "SWG-IND-2026W42" }, impactPaise: diff, severity: "high", impactKind: "recoverable", afterCorrection: true, description: "Swiggy Indiranagar W42: every delivered order charged 25% commission instead of the contracted 22%." });
  }
  // A3: Swiggy KOR W41 TDS at 1% instead of 0.1%
  {
    const os = findCycleOrders("swiggy", "KOR", 41).filter((o) => o.status === "delivered");
    let diff = 0;
    for (const o of os) {
      const before = o.tds;
      o.tds = mulBps(orderGross(o), 100); recomputeNet(o);
      diff += o.tds - before;
    }
    plants.push({ id: "A3", type: "AGG_TDS_RATE", outletId: "KOR", keys: { platform: "swiggy", cycleId: "SWG-KOR-2026W41" }, impactPaise: diff, severity: "medium", impactKind: "recoverable", afterCorrection: true, description: "Swiggy Koramangala W41: TDS u/s 194O deducted at 1% instead of 0.1%." });
  }
  // A4: Zomato IND W41, 3 delivered orders carry refund deductions
  {
    const os = findCycleOrders("zomato", "IND", 41).filter((o) => o.status === "delivered");
    const amts = [R(412), R(538), R(536)];
    [3, 11, 19].forEach((idx, i) => { os[idx].refundDeduction = amts[i]; recomputeNet(os[idx]); });
    plants.push({ id: "A4", type: "AGG_REFUND_ON_DELIVERED", outletId: "IND", keys: { platform: "zomato", cycleId: "ZOM-IND-2026W41" }, impactPaise: amts.reduce((a, b) => a + b, 0), severity: "medium", impactKind: "recoverable", afterCorrection: true, description: "Zomato Indiranagar W41: three delivered orders carry refund deductions (412 + 538 + 536)." });
  }
  // A5: Swiggy KOR W43 duplicate order line
  {
    const os = findCycleOrders("swiggy", "KOR", 43).filter((o) => o.status === "delivered");
    const o = os[7];
    o.itemTotal = R(612);
    const pr = priceOrder("swiggy", { item: o.itemTotal, pkg: o.packaging, rd: o.restaurantDiscount, pd: o.platformDiscount, cancelled: false });
    Object.assign(o, { customerGst95: pr.customerGst95, commission: pr.commission, commissionGst: pr.commissionGst, pgCharges: pr.pgCharges, tds: pr.tds });
    recomputeNet(o);
    const dup: SettlementRecord = { ...o, id: `${o.id}#2` };
    orders.push(dup);
    plants.push({ id: "A5", type: "AGG_DUPLICATE_ORDER", outletId: "KOR", keys: { platform: "swiggy", cycleId: "SWG-KOR-2026W43", orderId: o.orderId }, impactPaise: o.netPayout, severity: "medium", impactKind: "recoverable", afterCorrection: true, description: `Swiggy Koramangala W43: order ${o.orderId} appears twice in the settlement report.` });
  }

  // ---- cycles ----
  const cycles: CycleGT[] = [];
  const bank: BankRow[] = [];
  let bankSeq = 0;
  const pushBank = (date: ISODate, narration: string, refNo: string, withdrawal: Paise, deposit: Paise) => bank.push({ date, narration, ref: refNo, withdrawal, deposit, seq: bankSeq++ });
  for (const def of CYCLE_DEFS) {
    for (const outlet of OUTLETS) {
      for (const platform of ["swiggy", "zomato"] as Platform[]) {
        const cid = cycleIdOf(platform, outlet.id, def.week);
        const os = orders.filter((o) => o.cycleId === cid);
        const pay = payoutFor(platform, def.start);
        const utr = `${platform === "swiggy" ? "AXISN26" : "ICICR26"}${String(doy(pay)).padStart(3, "0")}${rng.digits(6)}`;
        const net = os.reduce((a, o) => a + o.netPayout, 0);
        os.forEach((o) => { o.utr = utr; o.payoutDate = pay; });
        cycles.push({ platform, outletId: outlet.id, cycleId: cid, week: def.week, start: def.start, end: def.end, payoutDate: pay, utr, orders: os, net, bankDate: null, bankAmount: null });
      }
    }
  }
  const cyc = (platform: Platform, outlet: OutletId, week: number) => cycles.find((c) => c.cycleId === cycleIdOf(platform, outlet, week))!;
  for (const c of cycles) {
    if (c.payoutDate > "2026-10-31") continue; // W44 is in transit at month end (T1-T4)
    let date = c.payoutDate;
    let amount = c.net;
    if (c.cycleId === "ZOM-KOR-2026W42") amount = c.net - 325000; // A1 short payment
    if (c.cycleId === "SWG-IND-2026W41") amount = c.net - 50; // N3 within tolerance
    if (c.cycleId === "SWG-IND-2026W43") date = "2026-10-31"; // A6 delayed payout
    c.bankDate = date; c.bankAmount = amount;
    const o = outletById(c.outletId);
    const narration = c.platform === "swiggy"
      ? `NEFT CR-UTIB0000123-BUNDL TECHNOLOGIES PVT LTD-SWG PAYOUT ${o.swiggyRestId}-${c.utr}`
      : `IMPS/ZOMATO LTD/RES ${o.zomatoResId}/${c.utr}`;
    pushBank(date, narration, c.utr, 0, amount);
  }
  plants.push({ id: "A1", type: "AGG_SHORT_PAYMENT", outletId: "KOR", keys: { platform: "zomato", cycleId: "ZOM-KOR-2026W42" }, impactPaise: 325000, severity: "high", impactKind: "recoverable", afterCorrection: true, description: "Zomato Koramangala W42: bank credit is exactly ₹3,250 less than the settlement report net (same UTR)." });
  plants.push({ id: "A6", type: "AGG_PAYOUT_DELAYED", outletId: "IND", keys: { platform: "swiggy", cycleId: "SWG-IND-2026W43" }, impactPaise: 0, severity: "low", impactKind: "timing", afterCorrection: true, description: "Swiggy Indiranagar W43: payout expected 28 Oct, credited 31 Oct (3 days, SLA is 2)." });
  controls.push({ id: "N3", description: "Swiggy Indiranagar W41 bank credit is ₹0.50 below the report net (rounding, within the ₹1 tolerance) and must not be flagged." });
  controls.push({ id: "N8", description: "All other aggregator payouts are credited on the expected date and match to the paisa." });
  for (const [platform, outlet] of [["swiggy", "KOR"], ["swiggy", "IND"], ["zomato", "KOR"], ["zomato", "IND"]] as [Platform, OutletId][]) {
    const c = cyc(platform, outlet, 44);
    plants.push({ id: `T-${c.cycleId}`, type: "AGG_PAYOUT_IN_TRANSIT", outletId: outlet, keys: { platform, cycleId: c.cycleId }, impactPaise: c.net, severity: "info", impactKind: "timing", afterCorrection: true, description: `${PLATFORMS[platform].name} ${outletById(outlet).short} W44: payout due ${c.payoutDate}, after the statement period (in transit).`, expectedStatus: "expected" });
  }

  // ======================= 2. VENDORS =======================
  const vendorInvoices: VendorInv[] = [];
  const payments: PaymentGT[] = [];
  const mk = (v: VendorConfig, n: number, date: ISODate, ship: OutletId, opt: { taxable?: Paise; total?: Paise; rateBps?: number; docStmt?: string; docTally?: string } = {}) => {
    const rate = opt.rateBps ?? v.gstRateBps;
    let taxable: Paise, total: Paise;
    if (opt.total !== undefined) { total = opt.total; taxable = Math.round((total * 10000) / (10000 + rate)); }
    else { taxable = opt.taxable ?? 0; total = taxable + mulBps(taxable, rate); }
    const gst = total - taxable;
    const inv: VendorInv = {
      vendorKey: v.key, n, date, docStmt: opt.docStmt ?? "", docTally: opt.docTally ?? opt.docStmt ?? "", ship, rateBps: rate, taxable, gst, total,
      booksTotal: total, booksTaxable: taxable, booksGst: gst, inBooks: true, in2b: rate > 0, dupInBooks: false,
    };
    vendorInvoices.push(inv);
    return inv;
  };
  const V = (k: string) => VENDORS.find((v) => v.key === k)!;
  const rnd = (lo: number, hi: number) => R(rng.int(lo, hi));
  const ship = () => (rng.chance(0.5) ? "KOR" : "IND") as OutletId;
  // FFA
  [[398, "2026-10-02"], [405, "2026-10-06"], [412, "2026-10-09"], [419, "2026-10-13"], [426, "2026-10-17"], [433, "2026-10-21"], [440, "2026-10-25"], [447, "2026-10-29"]].forEach(([n, d]) => {
    const docStmt = `FFA/25-26/${n}`; const docTally = `FFA/2526/${String(n).padStart(4, "0")}`;
    if (n === 412) mk(V("FFA"), n as number, d as string, "KOR", { total: R(18640), docStmt, docTally });
    else mk(V("FFA"), n as number, d as string, ship(), { taxable: rnd(8000, 28000), docStmt, docTally });
  });
  // CSF
  [[1182, "2026-10-03"], [1184, "2026-10-08"], [1185, "2026-10-14"], [1186, "2026-10-19"], [1187, "2026-10-24"], [1189, "2026-10-28"]].forEach(([n, d]) => {
    const docStmt = `CS-${n}`;
    if (n === 1187) mk(V("CSF"), n as number, d as string, "IND", { taxable: R(26000), docStmt });
    else mk(V("CSF"), n as number, d as string, ship(), { taxable: rnd(6000, 26000), docStmt });
  });
  // DDP (exempt)
  [[930, "2026-10-01"], [932, "2026-10-04"], [934, "2026-10-08"], [936, "2026-10-12"], [938, "2026-10-16"], [940, "2026-10-20"], [942, "2026-10-24"], [945, "2026-10-28"]].forEach(([n, d]) => {
    const docStmt = `DDP-0${n}`;
    if (n === 938) mk(V("DDP"), n as number, d as string, "KOR", { taxable: R(12480), docStmt });
    else mk(V("DDP"), n as number, d as string, ship(), { taxable: rnd(5000, 19000), docStmt });
  });
  // PRP
  [[2284, "2026-10-05"], [2290, "2026-10-12"], [2296, "2026-10-19"], [2301, "2026-10-26"]].forEach(([n, d]) => {
    const docStmt = `PRP-${n}`;
    if (n === 2290) mk(V("PRP"), n as number, d as string, "IND", { taxable: R(25000), docStmt });
    else mk(V("PRP"), n as number, d as string, ship(), { taxable: rnd(6000, 24000), docStmt });
  });
  // SRT
  [[768, "2026-10-03"], [771, "2026-10-08"], [775, "2026-10-14"], [778, "2026-10-20"], [782, "2026-10-27"]].forEach(([n, d]) => {
    const docStmt = `SRT/0${n}/25-26`;
    if (n === 771) mk(V("SRT"), n as number, d as string, "KOR", { taxable: R(14200), rateBps: 1200, docStmt });
    else if (n === 778) mk(V("SRT"), n as number, d as string, "IND", { taxable: rnd(5000, 15000), docStmt, docTally: "SR-778" });
    else mk(V("SRT"), n as number, d as string, ship(), { taxable: rnd(4000, 16000), docStmt });
  });
  // SGG (photo)
  [[1043, "2026-10-04", R(9441)], [1051, "2026-10-11", R(4720)], [1058, "2026-10-22", 0]].forEach(([n, d, t]) => {
    const docStmt = `SGG-${n}`;
    if (t) mk(V("SGG"), n as number, d as string, n === 1051 ? "IND" : "KOR", { total: t as number, docStmt });
    else mk(V("SGG"), n as number, d as string, "KOR", { taxable: rnd(3000, 8000), docStmt });
  });
  // UVG, CPF (books only)
  ["2026-10-02", "2026-10-07", "2026-10-12", "2026-10-17", "2026-10-22", "2026-10-27"].forEach((d, i) => mk(V("UVG"), 305 + i, d, ship(), { taxable: rnd(3000, 9000), docStmt: `UV-${305 + i}` }));
  ["2026-10-05", "2026-10-15", "2026-10-25"].forEach((d, i) => mk(V("CPF"), i + 1, d, ship(), { taxable: rnd(6000, 11000), docStmt: `CPF/OCT/26/${pad2(i + 1)}` }));

  // ---- Tally-side vendor plants ----
  const findInv = (key: string, n: number) => vendorInvoices.find((v) => v.vendorKey === key && v.n === n)!;
  {
    const v = findInv("FFA", 412); v.dupInBooks = true; // V1
    plants.push({ id: "V1", type: "VENDOR_DUPLICATE_BILL", outletId: "KOR", keys: { vendorKey: "FFA", docNoNorm: "FFA412" }, impactPaise: v.total, severity: "high", impactKind: "cash_at_risk", afterCorrection: true, description: "Fresh Farms Agro invoice FFA/2526/0412 was booked twice in Tally (9 Oct and again 14 Oct). The vendor statement shows it once." });
  }
  { const v = findInv("CSF", 1187); v.inBooks = false; // V2 + G2
    plants.push({ id: "V2", type: "VENDOR_INVOICE_MISSING_IN_BOOKS", outletId: "IND", keys: { vendorKey: "CSF", docNoNorm: "CS1187" }, impactPaise: v.total, severity: "high", impactKind: "books_correction", afterCorrection: true, description: "Coastal Seafoods CS-1187 (24 Oct, delivered to Indiranagar) is on the vendor statement and in GSTR-2B but was never booked in Tally." });
    plants.push({ id: "G2", type: "GST_2B_NOT_IN_BOOKS", outletId: "COMPANY", keys: { gstin: V("CSF").gstin, invoiceNoNorm: "CS1187" }, impactPaise: v.gst, severity: "medium", impactKind: "itc_at_risk", afterCorrection: true, description: "GSTR-2B shows Coastal Seafoods CS-1187 with input GST that is not claimable until the bill is booked (related to V2)." }); }
  { const v = findInv("DDP", 938); v.booksTotal = R(12840); v.booksTaxable = R(12840); v.booksGst = 0; // V3
    plants.push({ id: "V3", type: "VENDOR_AMOUNT_MISMATCH", outletId: "KOR", keys: { vendorKey: "DDP", docNoNorm: "DDP938" }, impactPaise: 36000, severity: "medium", impactKind: "books_correction", afterCorrection: true, description: "Daily Dairy DDP-0938: vendor billed ₹12,480.00, Tally has ₹12,840.00 (digits transposed)." }); }
  { const v = findInv("SRT", 771); v.booksTaxable = v.taxable; v.booksGst = mulBps(v.taxable, 500); v.booksTotal = v.booksTaxable + v.booksGst; // V6 + G4
    const diff = v.total - v.booksTotal;
    plants.push({ id: "V6", type: "VENDOR_AMOUNT_MISMATCH", outletId: "KOR", keys: { vendorKey: "SRT", docNoNorm: "SRT771" }, impactPaise: diff, severity: "medium", impactKind: "books_correction", afterCorrection: true, description: "Spice Route SRT/0771/25-26: vendor charged 12% GST (₹15,904.00); Tally booked 5% (₹14,910.00)." });
    plants.push({ id: "G4", type: "GST_VALUE_MISMATCH", outletId: "KOR", keys: { gstin: V("SRT").gstin, invoiceNoNorm: "SRT771" }, impactPaise: diff, severity: "medium", impactKind: "itc_at_risk", afterCorrection: true, description: "GSTR-2B has CGST+SGST of ₹1,704 for SRT/0771/25-26 while Tally booked ₹710 (related to V6)." }); }
  {
    const v = findInv("PRP", 2290); v.in2b = false; // G1
    plants.push({ id: "G1", type: "GST_ITC_MISSING_IN_2B", outletId: "IND", keys: { gstin: V("PRP").gstin, invoiceNoNorm: "PRP2290" }, impactPaise: v.gst, severity: "high", impactKind: "itc_at_risk", afterCorrection: true, description: "PackRight PRP-2290 (₹25,000 + ₹4,500 GST) is in Tally and on the vendor statement but missing from GSTR-2B: the vendor has not filed GSTR-1." });
  }
  {
    const v = findInv("SRT", 778);
    plants.push({ id: "G5", type: "GST_INVOICE_NO_SUGGESTED", outletId: "IND", keys: { gstin: V("SRT").gstin, invoiceNoNorm: normInvoiceNo(v.docStmt) }, impactPaise: 0, severity: "low", impactKind: "none", afterCorrection: true, description: "Tally bill ref 'SR-778' differs from the GSTR-2B invoice number 'SRT/0778/25-26' (same GSTIN and amounts)." });
    controls.push({ id: "N6", description: "Spice Route 'SR-778' vs 'SRT/0778/25-26' is a fuzzy match with equal amount in the vendor reconciliation (noted, not an exception); only the GST side raises G5." });
  }
  controls.push({ id: "N1", description: "Shree Ganesh SGG-1043: vendor shows ₹9,440.60, Tally ₹9,441.00 (₹0.40, within the ₹1 tolerance)." });
  controls.push({ id: "N2", description: "Fresh Farms invoice numbers 'FFA/25-26/412' vs 'FFA/2526/0412' match through normalisation in both vendor and GST reconciliations." });
  controls.push({ id: "N4", description: "'Daily Dairy Pdts' (Tally) and 'DAILY DAIRY PRODUCTS PVT LTD' (statement) resolve to one party." });
  controls.push({ id: "N5", description: "Urban Veggies and Daily Dairy are GST-exempt, so they are not expected in GSTR-2B." });
  controls.push({ id: "N7", description: "Swiggy's single monthly commission invoice equals the sum of ten weekly Tally journals (GST aggregation)." });

  // ---- payments & statements ----
  const payPlan: Record<string, { date: ISODate; fixed?: Paise }[]> = {
    FFA: [{ date: "2026-10-12" }, { date: "2026-10-26" }], CSF: [{ date: "2026-10-15" }, { date: "2026-10-29" }],
    DDP: [{ date: "2026-10-10" }, { date: "2026-10-20" }, { date: "2026-10-30" }], PRP: [{ date: "2026-10-14" }, { date: "2026-10-28", fixed: R(15000) }],
    SRT: [{ date: "2026-10-12" }, { date: "2026-10-27" }], SGG: [{ date: "2026-10-18" }], UVG: [{ date: "2026-10-08" }, { date: "2026-10-15" }, { date: "2026-10-22" }, { date: "2026-10-29" }], CPF: [{ date: "2026-10-20" }],
  };
  const openingOf: Record<string, Paise> = { FFA: R(21480), CSF: R(9300), DDP: R(14250), PRP: R(18700), SRT: R(7600), SGG: R(3400), UVG: 0, CPF: 0 };
  const statements: Record<string, StmtLine[]> = {};
  const cnLines: StmtLine[] = [];
  for (const v of VENDORS) {
    const invs = vendorInvoices.filter((i) => i.vendorKey === v.key).sort((a, b) => a.date.localeCompare(b.date));
    const outstanding: { date: ISODate; amount: Paise }[] = [];
    if (openingOf[v.key]) outstanding.push({ date: "2026-09-30", amount: openingOf[v.key] });
    invs.forEach((i) => outstanding.push({ date: i.date, amount: i.total }));
    for (const p of payPlan[v.key] ?? []) {
      let amount = p.fixed ?? 0;
      if (!p.fixed) {
        const keep: typeof outstanding = [];
        for (const o of outstanding) { if (dayDiff(o.date, p.date) >= 5) amount += o.amount; else keep.push(o); }
        outstanding.length = 0; outstanding.push(...keep);
      }
      if (amount <= 0) continue;
      const utr = `HDFCN26${String(doy(p.date)).padStart(3, "0")}${rng.digits(7)}`;
      payments.push({ vendorKey: v.key, date: p.date, amount, utr, onStatement: !(v.key === "PRP" && p.fixed) });
    }
    // build statement
    type Ev = { date: ISODate; order: number; line: Omit<StmtLine, "balance"> };
    const evs: Ev[] = [];
    for (const i of invs) evs.push({ date: i.date, order: 0, line: { date: i.date, docNo: i.docStmt, type: "invoice", description: `Tax invoice ${i.docStmt}`, debit: i.total, credit: 0, shipTo: i.ship, taxable: i.taxable, gst: i.gst, total: i.total } });
    for (const p of payments.filter((x) => x.vendorKey === v.key && x.onStatement)) evs.push({ date: p.date, order: 1, line: { date: p.date, docNo: null, type: "payment", description: `Payment received NEFT ${p.utr}`, debit: 0, credit: p.amount, shipTo: null } });
    if (v.key === "SRT") {
      const cn = { date: "2026-10-19", docNo: "SRT-CN-021", type: "credit_note" as VendorDocType, description: "Credit note - damaged goods", debit: 0, credit: R(2150), shipTo: "KOR" as OutletId };
      evs.push({ date: cn.date, order: 2, line: cn });
      plants.push({ id: "V5", type: "VENDOR_CREDIT_NOT_IN_BOOKS", outletId: "COMPANY", keys: { vendorKey: "SRT", docNoNorm: normInvoiceNo("SRT-CN-021") }, impactPaise: R(2150), severity: "medium", impactKind: "recoverable", afterCorrection: true, description: "Spice Route credit note SRT-CN-021 (₹2,150, damaged goods) is on the vendor statement but not booked in Tally." });
    }
    evs.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    let bal = openingOf[v.key];
    const lines: StmtLine[] = [];
    if (openingOf[v.key] || v.expectsStatement) lines.push({ date: "2026-10-01", docNo: null, type: "opening", description: "Opening balance", debit: 0, credit: 0, balance: bal, shipTo: null });
    for (const e of evs) { bal += e.line.debit - e.line.credit; lines.push({ ...e.line, balance: bal }); }
    statements[v.key] = lines;
  }
  plants.push({ id: "V4", type: "VENDOR_PAYMENT_NOT_ACKNOWLEDGED", outletId: "COMPANY", keys: { vendorKey: "PRP", date: "2026-10-28" }, impactPaise: R(15000), severity: "medium", impactKind: "books_correction", afterCorrection: true, description: "A ₹15,000 NEFT payment to PackRight on 28 Oct is in Tally and the bank but not acknowledged on the vendor statement." });
  plants.push({ id: "X1", type: "VENDOR_AMOUNT_MISMATCH", outletId: "IND", keys: { vendorKey: "SGG", docNoNorm: "SGG1051" }, impactPaise: 600, severity: "low", impactKind: "books_correction", afterCorrection: false, description: "Photo OCR reads Shree Ganesh SGG-1051 as ₹4,726 (confidence 0.58) while the true bill is ₹4,720. Disappears after the analyst corrects the row (FR-9)." });

  // ======================= 3. TALLY VOUCHERS =======================
  const tally: TallyVoucher[] = [];
  const BANK = COMPANY.bankLedger;
  const purchaseLedger: Record<string, string> = { FFA: "Purchases - Vegetables & Produce", CSF: "Purchases - Seafood", DDP: "Purchases - Dairy", PRP: "Purchases - Packaging", SRT: "Purchases - Spices & Grocery", SGG: "Fuel & Gas Expenses", UVG: "Purchases - Vegetables & Produce", CPF: "Housekeeping Expenses" };
  const purchases: TallyVoucher[] = [];
  const split = (g: Paise): [Paise, Paise] => { const c = Math.floor(g / 2); return [c, g - c]; };
  for (const i of vendorInvoices.filter((x) => x.inBooks).sort((a, b) => a.date.localeCompare(b.date))) {
    const v = V(i.vendorKey);
    const mkVoucher = (date: ISODate): TallyVoucher => {
      const lines: LedgerLine[] = [{ ledger: purchaseLedger[v.key], debit: i.booksTaxable, credit: 0 }];
      if (i.booksGst > 0) { const [c, s] = split(i.booksGst); lines.push({ ledger: "Input CGST", debit: c, credit: 0 }, { ledger: "Input SGST", debit: s, credit: 0 }); }
      return { date, type: "Purchase", no: "", party: v.tallyLedger, partyDrCr: "Cr", partyAmount: i.booksTotal, lines, narration: `Purchase bill ${i.docTally}`, costCentre: i.ship, billRef: i.docTally, gstin: v.gstin, touchesBank: false };
    };
    purchases.push(mkVoucher(i.date));
    if (i.dupInBooks) purchases.push(mkVoucher("2026-10-14")); // V1 duplicate entry
  }
  purchases.sort((a, b) => a.date.localeCompare(b.date));
  purchases.forEach((p, k) => (p.no = `P-${101 + k}`));
  tally.push(...purchases);
  // vendor payments
  const pays = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  let pyNo = 201;
  for (const p of pays) {
    const v = V(p.vendorKey);
    tally.push({ date: p.date, type: "Payment", no: `PY-${pyNo++}`, party: v.tallyLedger, partyDrCr: "Dr", partyAmount: p.amount, lines: [{ ledger: BANK, debit: 0, credit: p.amount }], narration: `NEFT to ${v.name} UTR ${p.utr}`, costCentre: null, billRef: "", gstin: v.gstin, touchesBank: true });
    pushBank(p.date, `NEFT DR-HDFC0001234-${v.name.toUpperCase()}-${p.utr}`, p.utr, p.amount, 0);
  }
  // expenses
  const expenses: [ISODate, string, Paise, string, OutletId | null][] = [
    ["2026-10-01", "Rent - Koramangala", R(120000), "NEFT DR-LANDLORD KORAMANGALA RENT OCT", "KOR"],
    ["2026-10-01", "Rent - Indiranagar", R(95000), "NEFT DR-LANDLORD INDIRANAGAR RENT OCT", "IND"],
    ["2026-10-01", "Salaries & Wages", R(212400), "NEFT DR-SALARY OCT BATCH 1", null],
    ["2026-10-07", "Salaries & Wages", R(161800), "NEFT DR-SALARY OCT BATCH 2", null],
    ["2026-10-15", "Electricity Charges", R(48260), "BESCOM ONLINE PAYMENT OCT", null],
    ["2026-10-20", "GST Payable", R(112430), "GST PAYMENT CHALLAN SEP RETURN", null],
  ];
  expenses.forEach(([date, ledger, amt, narr, oc], k) => {
    const refNo = `EXP${rng.digits(8)}`;
    tally.push({ date, type: "Payment", no: `PY-${pyNo++}`, party: ledger, partyDrCr: "Dr", partyAmount: amt, lines: [{ ledger: BANK, debit: 0, credit: amt }], narration: narr, costCentre: oc, billRef: "", gstin: "", touchesBank: true });
    pushBank(date, narr, refNo, amt, 0);
    void k;
  });
  // card settlements (daily)
  let rNo = 301;
  for (let d = 1; d <= 31; d++) {
    const date = `2026-10-${pad2(d)}`;
    for (const o of OUTLETS) {
      const amt = R(Math.round((7000 + rng.next() * 14000) * WD_FACTOR[weekday(date)]));
      const refNo = `MS${rng.digits(9)}`;
      pushBank(date, `HDFC MERCHANT SETL MID ${o.merchantMid} ${o.id}`, refNo, 0, amt);
      tally.push({ date, type: "Receipt", no: `R-0${rNo++}`, party: `Card Sales - ${o.short}`, partyDrCr: "Cr", partyAmount: amt, lines: [{ ledger: BANK, debit: amt, credit: 0 }], narration: `Card settlement MID ${o.merchantMid} ${refNo}`, costCentre: o.id, billRef: "", gstin: "", touchesBank: true });
    }
  }
  // aggregator receipts + journals
  let jNo = 501;
  for (const c of cycles) {
    const P = PLATFORMS[c.platform];
    // journal booked at cycle end
    const gross = c.orders.reduce((a, o) => a + orderGross(o), 0);
    const comm = c.orders.reduce((a, o) => a + o.commission + o.pgCharges + o.platformFee, 0);
    const gst = c.orders.reduce((a, o) => a + o.commissionGst, 0);
    const other = c.orders.reduce((a, o) => a + o.adSpend + o.penalties + o.refundDeduction + o.otherAdjustments, 0);
    const tds = c.orders.reduce((a, o) => a + o.tds, 0);
    const lines: LedgerLine[] = [];
    if (P.interState) lines.push({ ledger: P.feesLedger(c.outletId), debit: comm + gst, credit: 0 }); // Zomato: GST booked inside the expense (plant G3)
    else {
      lines.push({ ledger: P.feesLedger(c.outletId), debit: comm, credit: 0 });
      const [cg, sg] = split(gst);
      lines.push({ ledger: "Input CGST", debit: cg, credit: 0 }, { ledger: "Input SGST", debit: sg, credit: 0 });
    }
    if (other > 0) lines.push({ ledger: P.otherLedger(c.outletId), debit: other, credit: 0 });
    if (tds > 0) lines.push({ ledger: "TDS Receivable 194O", debit: tds, credit: 0 });
    lines.push({ ledger: P.salesLedger(c.outletId), debit: 0, credit: gross });
    tally.push({ date: c.end, type: "Journal", no: `J-${jNo++}`, party: P.receivableLedger(c.outletId), partyDrCr: "Dr", partyAmount: c.net, lines, narration: `${c.cycleId} settlement`, costCentre: c.outletId, billRef: P.invoiceNo, gstin: P.gstin, touchesBank: false });
    // receipt booked from the bank credit
    if (c.bankDate !== null && c.bankAmount !== null) {
      if (c.cycleId === "ZOM-IND-2026W43") continue; // A7: bank credit never booked in Tally
      let amount = c.bankAmount;
      if (c.cycleId === "SWG-KOR-2026W42") { amount = transposeRupees(c.bankAmount); plants.push({ id: "A9", type: "BOOKS_BANK_AMOUNT_MISMATCH", outletId: "KOR", keys: { utr: c.utr }, impactPaise: Math.abs(amount - c.bankAmount), severity: "medium", impactKind: "books_correction", afterCorrection: true, description: `Swiggy Koramangala W42: Tally receipt is ₹${(amount / 100).toFixed(2)} but the bank credit is ₹${(c.bankAmount / 100).toFixed(2)} (two rupee digits transposed).` }); }
      tally.push({ date: c.bankDate, type: "Receipt", no: `R-0${rNo++}`, party: P.receivableLedger(c.outletId), partyDrCr: "Cr", partyAmount: amount, lines: [{ ledger: BANK, debit: amount, credit: 0 }], narration: `${c.cycleId} payout UTR ${c.utr}`, costCentre: c.outletId, billRef: "", gstin: "", touchesBank: true });
    }
  }
  {
    const c = cyc("zomato", "IND", 43);
    plants.push({ id: "A7", type: "BANK_CREDIT_NOT_IN_BOOKS", outletId: "IND", keys: { utr: c.utr }, impactPaise: c.bankAmount ?? c.net, severity: "medium", impactKind: "books_correction", afterCorrection: true, description: "Zomato Indiranagar W43: the 29 Oct bank credit has no receipt voucher in Tally (the settlement journal exists)." });
    // A8
    tally.push({ date: "2026-10-30", type: "Receipt", no: "R-0457", party: "Zomato Receivable - Koramangala", partyDrCr: "Cr", partyAmount: R(41275), lines: [{ ledger: BANK, debit: R(41275), credit: 0 }], narration: "ZOM-KOR-2026W44 advance", costCentre: "KOR", billRef: "", gstin: "", touchesBank: true });
    plants.push({ id: "A8", type: "BOOKS_RECEIPT_NOT_IN_BANK", outletId: "KOR", keys: { voucherNo: "R-0457" }, impactPaise: R(41275), severity: "high", impactKind: "cash_at_risk", afterCorrection: true, description: "Tally receipt R-0457 (30 Oct, Zomato Koramangala, ₹41,275, 'W44 advance') has no matching bank credit." });
  }
  tally.sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));

  // ======================= 4. GSTR-2B =======================
  const gst2b: Gst2bRow[] = [];
  for (const i of vendorInvoices) {
    if (!i.in2b) continue;
    const v = V(i.vendorKey);
    const [cg, sg] = split(i.gst);
    gst2b.push({ gstin: v.gstin, name: v.name, invoiceNo: i.docStmt, date: i.date, value: i.total, taxable: i.taxable, igst: 0, cgst: cg, sgst: sg, cess: 0 });
  }
  {
    const sw = cycles.filter((c) => c.platform === "swiggy");
    const tax = sw.reduce((a, c) => a + c.orders.reduce((x, o) => x + o.commission + o.pgCharges + o.platformFee, 0), 0);
    // sum the weekly CGST/SGST exactly as booked in Tally journals
    let cgT = 0, sgT = 0;
    for (const c of sw) { const g = c.orders.reduce((x, o) => x + o.commissionGst, 0); const [cg, sg] = split(g); cgT += cg; sgT += sg; }
    gst2b.push({ gstin: PLATFORMS.swiggy.gstin, name: PLATFORMS.swiggy.legalName, invoiceNo: PLATFORMS.swiggy.invoiceNo, date: "2026-10-31", value: tax + cgT + sgT, taxable: tax, igst: 0, cgst: cgT, sgst: sgT, cess: 0 });
    const zo = cycles.filter((c) => c.platform === "zomato");
    const ztax = zo.reduce((a, c) => a + c.orders.reduce((x, o) => x + o.commission + o.pgCharges + o.platformFee, 0), 0);
    const zg = zo.reduce((a, c) => a + c.orders.reduce((x, o) => x + o.commissionGst, 0), 0);
    gst2b.push({ gstin: PLATFORMS.zomato.gstin, name: PLATFORMS.zomato.legalName, invoiceNo: PLATFORMS.zomato.invoiceNo, date: "2026-10-31", value: ztax + zg, taxable: ztax, igst: zg, cgst: 0, sgst: 0, cess: 0 });
    plants.push({ id: "G3", type: "GST_2B_NOT_IN_BOOKS", outletId: "COMPANY", keys: { gstin: PLATFORMS.zomato.gstin, invoiceNoNorm: normInvoiceNo(PLATFORMS.zomato.invoiceNo) }, impactPaise: zg, severity: "high", impactKind: "itc_at_risk", afterCorrection: true, description: "Zomato's monthly commission invoice (IGST 18%) is in GSTR-2B, but Tally books Zomato commission gross with no input-GST lines, so the ITC is never claimed." });
  }

  // ======================= 5. BANK STATEMENT =======================
  bank.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
  let bal = COMPANY.openingBalancePaise;
  for (const b of bank) { bal += b.deposit - b.withdrawal; b.balance = bal; }

  void isoWeek;
  return { orders, cycles, bank, tally, vendorInvoices, payments, statements, cnLines, gst2b, plants, controls, bankOpening: COMPANY.openingBalancePaise, bankClosing: bal };
}
