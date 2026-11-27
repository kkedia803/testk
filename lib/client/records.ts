import { fmtDateShort } from "../domain/dates";
import { formatBps, formatINR } from "../domain/format";
import type { ParsedDataset, Paise, ReconcileResult, SourceKind } from "../domain/types";

export interface RecordView {
  id: string;
  source: SourceKind;
  title: string;
  subtitle?: string;
  fields: [string, string][];
  amount?: Paise;
  fileId?: string;
  row?: number;
  page?: number;
}

const m = (p: Paise) => formatINR(p);

export function buildRecordIndex(datasets: ParsedDataset[], recon: ReconcileResult | null): Map<string, RecordView> {
  const idx = new Map<string, RecordView>();
  const ordered = [...datasets].sort((a, b) => (a.kind === "tally_daybook" ? 0 : 1) - (b.kind === "tally_daybook" ? 0 : 1));
  for (const d of ordered) {
    if (d.kind === "tally_daybook" || d.kind === "tally_ledger") {
      for (const e of d.entries) if (!idx.has(e.id)) idx.set(e.id, { id: e.id, source: "tally", title: `${e.voucherType} ${e.voucherNo}`, subtitle: e.partyLedger, amount: e.amount, fileId: e.ref.fileId, row: e.ref.row, fields: [["Date", fmtDateShort(e.date)], ["Party / ledger", e.partyLedger], ["Amount", `${m(e.amount)} ${e.drCr}`], ["Bill ref", e.billRef ?? "–"], ["Cost centre", e.outletId ?? "–"], ["Narration", e.narration || "–"], ["UTR", e.utr ?? "–"]] });
    } else if (d.kind === "vendor_statement") {
      for (const l of d.lines) idx.set(l.id, { id: l.id, source: "vendor", title: l.docNo ?? l.description, subtitle: l.vendorName, amount: l.debit || l.credit, fileId: l.ref.fileId, row: l.ref.row, page: l.ref.page, fields: [["Date", fmtDateShort(l.date)], ["Type", l.docType.replace("_", " ")], ["Doc no", l.docNo ?? "–"], [l.debit ? "Debit (billed)" : "Credit", m(l.debit || l.credit)], ["Extraction", `${l.extractionMode}${l.edited ? " (edited)" : ""} · ${Math.round(l.confidence * 100)}% confidence`]] });
    } else if (d.kind === "swiggy_payout" || d.kind === "zomato_payout") {
      for (const o of d.orders) idx.set(o.id, { id: o.id, source: o.platform, title: `Order ${o.orderId}`, subtitle: o.cycleId, amount: o.netPayout, fileId: o.ref.fileId, row: o.ref.row, fields: [["Order date", fmtDateShort(o.orderDate)], ["Status", o.status], ["Item total", m(o.itemTotal)], ["Commission", `${m(o.commission)} @ ${formatBps(o.commissionRateBps)}`], ["GST on fees", m(o.commissionGst)], ["TDS", m(o.tds)], ["Refund deduction", m(o.refundDeduction)], ["Net payout", m(o.netPayout)]] });
    } else if (d.kind === "bank_statement") {
      for (const b of d.txns) idx.set(b.id, { id: b.id, source: "bank", title: b.deposit ? `Credit ${m(b.deposit)}` : `Debit ${m(b.withdrawal)}`, subtitle: fmtDateShort(b.date), amount: b.deposit || b.withdrawal, fileId: b.ref.fileId, row: b.ref.row, fields: [["Date", fmtDateShort(b.date)], ["Narration", b.narration], [b.deposit ? "Deposit" : "Withdrawal", m(b.deposit || b.withdrawal)], ["UTR / ref", b.utr ?? b.refNo ?? "–"]] });
    } else if (d.kind === "gstr2b") {
      for (const g of d.invoices) idx.set(g.id, { id: g.id, source: "gstr2b", title: g.invoiceNo, subtitle: g.supplierName, amount: g.total, fileId: g.ref.fileId, row: g.ref.row, fields: [["Supplier GSTIN", g.supplierGstin], ["Invoice date", fmtDateShort(g.invoiceDate)], ["Taxable value", m(g.taxable)], ["IGST", m(g.igst)], ["CGST", m(g.cgst)], ["SGST", m(g.sgst)], ["ITC available", g.itcAvailable ? "Yes" : "No"]] });
    }
  }
  for (const c of recon?.cycles ?? []) idx.set(c.id, { id: c.id, source: c.platform, title: `Settlement ${c.cycleId}`, subtitle: `${c.orderCount} orders`, amount: c.netPayout, fields: [["Cycle", `${fmtDateShort(c.start)} – ${fmtDateShort(c.end)}`], ["Expected payout", fmtDateShort(c.expectedPayoutDate)], ["Gross sales", m(c.gross)], ["Commission", m(c.commission)], ["GST on fees", m(c.commissionGst)], ["TDS", m(c.tds)], ["Net payout", m(c.netPayout)], ["UTR", c.utr ?? "–"]] });
  return idx;
}
