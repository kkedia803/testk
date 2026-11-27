import { OUTLETS, PLATFORMS } from "../config/entity";
import { addDays, isoWeekId, parseDate, mondayOf, MONTH_LONG } from "../domain/dates";
import { parseAmount } from "../domain/money";
import type { OutletId, ParsedDataset, Platform, SettlementRecord } from "../domain/types";
import { ParseError } from "./errors";
import { detectHeader } from "./header-detect";
import { cellStr, type Rows, type Sheet } from "./sheet";

const MON = MONTH_LONG.map((m) => m.toLowerCase());
/** "12 Oct - 18 Oct 2026" or "Week 42 (12 Oct - 18 Oct 2026)" */
export function parseCycleRange(s: string): { start: string; end: string } | null {
  const m = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s*-\s*(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (!m) return null;
  const y = Number(m[5]);
  const pad = (n: number) => String(n).padStart(2, "0");
  const sm = MON.indexOf(m[2].toLowerCase()) + 1, em = MON.indexOf(m[4].toLowerCase()) + 1;
  if (!sm || !em) return null;
  const sy = sm > em ? y - 1 : y;
  return { start: `${sy}-${pad(sm)}-${pad(Number(m[1]))}`, end: `${y}-${pad(em)}-${pad(Number(m[3]))}` };
}

function build(platform: Platform, outletId: OutletId, platformOutletId: string, rec: Partial<SettlementRecord> & { orderId: string; orderDate: string; cycleStart: string; cycleEnd: string }, ref: SettlementRecord["ref"], seen: Map<string, number>): SettlementRecord {
  const base = `${platform}:${outletId}:${rec.orderId}`;
  const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
  return {
    id: n > 1 ? `${base}#${n}` : base, source: platform, platform, outletId, platformOutletId,
    cycleId: `${PLATFORMS[platform].cycleCode}-${outletId}-${isoWeekId(rec.cycleStart)}`,
    cycleStart: rec.cycleStart, cycleEnd: rec.cycleEnd, payoutDate: rec.payoutDate ?? addDays(mondayOf(rec.cycleStart), 7 + PLATFORMS[platform].payoutWeekday),
    utr: rec.utr ?? null, orderId: rec.orderId, orderDate: rec.orderDate, status: rec.status ?? "delivered",
    itemTotal: rec.itemTotal ?? 0, packaging: rec.packaging ?? 0, restaurantDiscount: rec.restaurantDiscount ?? 0, platformDiscount: rec.platformDiscount ?? 0,
    customerGst95: rec.customerGst95 ?? 0, commissionRateBps: rec.commissionRateBps ?? 0, commission: rec.commission ?? 0, commissionGst: rec.commissionGst ?? 0,
    pgCharges: rec.pgCharges ?? 0, platformFee: rec.platformFee ?? 0, adSpend: rec.adSpend ?? 0, penalties: rec.penalties ?? 0, refundDeduction: rec.refundDeduction ?? 0,
    otherAdjustments: rec.otherAdjustments ?? 0, tds: rec.tds ?? 0, tcs: rec.tcs ?? 0, netPayout: rec.netPayout ?? 0, ref,
  };
}

const pctToBps = (v: unknown): number => {
  const s = String(v ?? "").replace("%", "").trim();
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const statusOf = (s: string): SettlementRecord["status"] => (/cancel/i.test(s) ? "cancelled" : /refund/i.test(s) ? "refunded" : "delivered");

const SW_SPEC = {
  orderId: ["order id"], orderDate: ["order date"], status: ["order status"], item: ["item total"], pkg: ["packaging charges"], rd: ["restaurant discount"],
  pd: ["swiggy discount"], gst95: ["gst collected u/s 9(5)"], payable: ["customer payable"], rate: ["commission %"], commission: ["commission"],
  commGst: ["gst on commission (18%)", "gst on commission"], pg: ["payment collection charges"], fee: ["swiggy one fee"], cancel: ["cancellation deduction"],
  refund: ["customer refund deduction"], ad: ["ad spend"], tds: ["tds u/s 194o"], tcs: ["tcs u/s 52"], net: ["net payable"], cycle: ["payout cycle"], payout: ["payout date"], utr: ["utr"],
};

export function parseSwiggy(sheets: Sheet[], ctx: { fileId: string; fileName: string }, outletOverride: OutletId | null): { dataset: ParsedDataset; warnings: string[] } {
  const orderSheet = sheets.find((s) => detectHeader(s.rows, SW_SPEC, { minHits: 10, required: ["orderId", "net"] }));
  if (!orderSheet) throw new ParseError("PARSE_FAILED", "Could not find the Swiggy order-level sheet (Order ID, Commission, Net Payable...).", "Upload the weekly payout report with the 'Order Level' sheet.");
  const hdr = detectHeader(orderSheet.rows, SW_SPEC, { minHits: 10, required: ["orderId", "net"] })!;
  // outlet: from Summary sheet restaurant id
  let outlet: OutletId | null = outletOverride;
  let restId = "";
  for (const s of sheets) {
    const sh = detectHeader(s.rows, { name: ["restaurant name"], id: ["restaurant id"] }, { minHits: 2 });
    if (sh) {
      const row = s.rows[sh.row + 1];
      restId = cellStr(row?.[sh.map.id]);
      outlet = outlet ?? OUTLETS.find((o) => o.swiggyRestId === restId)?.id ?? null;
    }
  }
  if (!outlet) throw new ParseError("UNRECOGNISED", "Could not tell which outlet this Swiggy report belongs to.", "Choose the outlet manually.");
  const o = OUTLETS.find((x) => x.id === outlet)!;
  const m = hdr.map;
  const seen = new Map<string, number>();
  const orders: SettlementRecord[] = [];
  const warnings: string[] = [];
  for (let i = hdr.row + 1; i < orderSheet.rows.length; i++) {
    const r = orderSheet.rows[i];
    const orderId = cellStr(r[m.orderId]);
    const date = parseDate(r[m.orderDate]);
    if (!orderId || !date) continue;
    const range = parseCycleRange(cellStr(r[m.cycle]));
    if (!range) { warnings.push(`Row ${i + 1}: payout cycle '${cellStr(r[m.cycle])}' not understood.`); continue; }
    orders.push(build("swiggy", outlet, restId || o.swiggyRestId, {
      orderId, orderDate: date, cycleStart: range.start, cycleEnd: range.end, payoutDate: parseDate(r[m.payout]) ?? undefined, utr: cellStr(r[m.utr]) || null,
      status: statusOf(cellStr(r[m.status])), itemTotal: parseAmount(r[m.item]), packaging: parseAmount(r[m.pkg]), restaurantDiscount: parseAmount(r[m.rd]),
      platformDiscount: parseAmount(r[m.pd]), customerGst95: parseAmount(r[m.gst95]), commissionRateBps: pctToBps(r[m.rate]), commission: parseAmount(r[m.commission]),
      commissionGst: parseAmount(r[m.commGst]), pgCharges: parseAmount(r[m.pg]), platformFee: parseAmount(r[m.fee]), penalties: parseAmount(r[m.cancel]),
      refundDeduction: parseAmount(r[m.refund]), adSpend: parseAmount(r[m.ad]), tds: parseAmount(r[m.tds]), tcs: parseAmount(r[m.tcs]), netPayout: parseAmount(r[m.net]),
    }, { fileId: ctx.fileId, fileName: ctx.fileName, sheet: orderSheet.name, row: i + 1 }, seen));
  }
  if (!orders.length) throw new ParseError("PARSE_FAILED", "No orders were found in the Swiggy report.");
  return { dataset: { kind: "swiggy_payout", fileId: ctx.fileId, platform: "swiggy", outletId: outlet, orders }, warnings };
}

const ZO_SPEC = {
  resId: ["res id"], orderId: ["order id"], dt: ["order date time", "order date"], status: ["order status"], week: ["settlement week"], payout: ["payout date"],
  utr: ["utr number", "utr"], subtotal: ["subtotal"], pkg: ["packaging charge"], rd: ["res discount"], zd: ["zomato discount"],
  gst95: ["customer taxes (paid by zomato u/s 9(5))"], rate: ["commission rate"], commission: ["commission value"], pg: ["payment gateway fee"], service: ["service fee"],
  taxFee: ["tax on service & commission", "tax on service commission"], ads: ["ads deduction"], comp: ["customer compensation"], refund: ["refund deduction"],
  tds: ["tds 194o"], tcs: ["tcs"], net: ["net settlement amount"],
};

export function parseZomato(rows: Rows, ctx: { fileId: string; fileName: string; sheet: string }, outletOverride: OutletId | null): { dataset: ParsedDataset; warnings: string[] } {
  const hdr = detectHeader(rows, ZO_SPEC, { minHits: 10, required: ["orderId", "net", "resId"] });
  if (!hdr) throw new ParseError("PARSE_FAILED", "Could not find the Zomato settlement header (Res ID, Order ID, Net Settlement Amount...).", "Upload the order-level settlement CSV from the Zomato partner portal.");
  const m = hdr.map;
  const seen = new Map<string, number>();
  const orders: SettlementRecord[] = [];
  const warnings: string[] = [];
  let outlet: OutletId | null = outletOverride;
  for (let i = hdr.row + 1; i < rows.length; i++) {
    const r = rows[i];
    const orderId = cellStr(r[m.orderId]);
    const date = parseDate(r[m.dt]);
    if (!orderId || !date) continue;
    const resId = cellStr(r[m.resId]);
    const oc = OUTLETS.find((x) => x.zomatoResId === resId)?.id ?? outlet;
    if (!oc) throw new ParseError("UNRECOGNISED", `Unknown Zomato Res ID '${resId}'.`, "Choose the outlet manually.");
    outlet = oc;
    const range = parseCycleRange(cellStr(r[m.week]));
    if (!range) { warnings.push(`Row ${i + 1}: settlement week '${cellStr(r[m.week])}' not understood.`); continue; }
    orders.push(build("zomato", oc, resId, {
      orderId, orderDate: date, cycleStart: range.start, cycleEnd: range.end, payoutDate: parseDate(r[m.payout]) ?? undefined, utr: cellStr(r[m.utr]) || null,
      status: statusOf(cellStr(r[m.status])), itemTotal: parseAmount(r[m.subtotal]), packaging: parseAmount(r[m.pkg]), restaurantDiscount: parseAmount(r[m.rd]),
      platformDiscount: parseAmount(r[m.zd]), customerGst95: parseAmount(r[m.gst95]), commissionRateBps: pctToBps(r[m.rate]), commission: parseAmount(r[m.commission]),
      commissionGst: parseAmount(r[m.taxFee]), pgCharges: parseAmount(r[m.pg]), platformFee: parseAmount(r[m.service]), adSpend: parseAmount(r[m.ads]), penalties: parseAmount(r[m.comp]),
      refundDeduction: parseAmount(r[m.refund]), tds: parseAmount(r[m.tds]), tcs: parseAmount(r[m.tcs]), netPayout: parseAmount(r[m.net]),
    }, { fileId: ctx.fileId, fileName: ctx.fileName, sheet: ctx.sheet, row: i + 1 }, seen));
  }
  if (!orders.length || !outlet) throw new ParseError("PARSE_FAILED", "No orders were found in the Zomato report.");
  return { dataset: { kind: "zomato_payout", fileId: ctx.fileId, platform: "zomato", outletId: outlet, orders }, warnings };
}
