import { resolveParty } from "../config/resolve";
import { fnv1a } from "../domain/hash";
import { normInvoiceNo } from "../domain/normalise";
import type { ExtractionMode, OutletId, Paise, ParsedDataset, VendorDocType, VendorInvoice } from "../domain/types";

export interface RawStmtRow {
  date: string | null;
  docNo: string | null;
  description: string;
  typeHint?: string;
  docType?: VendorDocType;
  debit: Paise;
  credit: Paise;
  balance: Paise | null;
  shipTo: OutletId | null;
  confidence?: number;
  where?: { sheet?: string; row?: number; page?: number };
}

export function classifyRow(r: RawStmtRow): VendorDocType {
  if (r.docType) return r.docType;
  const text = `${r.typeHint ?? ""} ${r.description} ${r.docNo ?? ""}`;
  if (/opening/i.test(text)) return "opening";
  if (/\bCN\b|credit[\s-]?note|-CN-/i.test(text) || (r.debit < 0)) return "credit_note";
  if (/debit[\s-]?note|\bDN\b/i.test(text)) return "debit_note";
  if (r.credit > 0 && r.debit === 0) return "payment";
  if (r.debit > 0) return "invoice";
  return "other";
}

export interface FinalizeMeta {
  fileId: string;
  fileName: string;
  vendorName: string;
  vendorGstin: string | null;
  mode: ExtractionMode;
  model?: string;
  warnings: string[];
  baseConfidence: number;
}

export function finalizeVendorStatement(raw: RawStmtRow[], meta: FinalizeMeta): Extract<ParsedDataset, { kind: "vendor_statement" }> {
  const resolved = resolveParty(meta.vendorName, meta.vendorGstin);
  const vendorKey = resolved.key ?? (meta.vendorName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "VND");
  const seen = new Map<string, number>();
  const lines: VendorInvoice[] = [];
  let prevBal: Paise | null = null;
  for (const r of raw) {
    const docType = classifyRow(r);
    let debit = r.debit, credit = r.credit;
    if (docType === "credit_note" && debit < 0) { credit = -debit; debit = 0; }
    const docNo = docType === "payment" || docType === "opening" ? null : r.docNo && r.docNo.trim() ? r.docNo.trim() : null;
    const description = docType === "payment" && r.docNo && !r.description ? r.docNo : r.description;
    let conf = r.confidence ?? meta.baseConfidence;
    if (r.balance !== null && prevBal !== null && docType !== "opening") {
      const expect = prevBal + debit - credit;
      if (Math.abs(expect - r.balance) > 100) conf = Math.min(conf, 0.6);
    }
    if (docType === "opening") prevBal = r.balance;
    else if (r.balance !== null) prevBal = r.balance;
    else if (prevBal !== null) prevBal = prevBal + debit - credit;
    const norm = docNo ? normInvoiceNo(docNo) : null;
    const amount = debit || credit;
    const base = `vend:${vendorKey}:${docType}:${norm || fnv1a(`${r.date}|${amount}|${description}`)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    lines.push({
      id: n > 1 ? `${base}#${n}` : base, source: "vendor", vendorKey, vendorName: meta.vendorName, vendorGstin: meta.vendorGstin, date: r.date, docType, docNo, docNoNorm: norm,
      description, debit, credit, balance: r.balance, shipTo: r.shipTo, confidence: Math.max(0, Math.min(1, conf)), extractionMode: meta.mode, edited: false,
      ref: { fileId: meta.fileId, fileName: meta.fileName, sheet: r.where?.sheet, row: r.where?.row, page: r.where?.page },
    });
  }
  return {
    kind: "vendor_statement", fileId: meta.fileId, vendorKey, vendorName: meta.vendorName, vendorGstin: meta.vendorGstin,
    extraction: { mode: meta.mode, model: meta.model, warnings: meta.warnings, reviewed: false }, lines,
  };
}
