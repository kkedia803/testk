import { detectOutletFromText } from "../config/resolve";
import { GSTIN_RE } from "../domain/gstin";
import { parseDate } from "../domain/dates";
import { drCrSign, parseAmount } from "../domain/money";
import { finalizeVendorStatement, type RawStmtRow } from "../extraction/rows";
import type { ParsedDataset } from "../domain/types";
import { ParseError } from "./errors";
import { detectHeader } from "./header-detect";
import { cellStr, type Sheet } from "./sheet";

export const VENDOR_SPEC = {
  date: ["date", "txn date", "inv date", "doc date", "bill date"],
  docNo: ["bill no", "invoice #", "inv no", "doc no", "invoice no", "ref no", "invoice number"],
  voucher: ["voucher"], desc: ["description", "particulars"], type: ["type"], shipTo: ["delivery to"],
  debit: ["bill amount", "debit (inr)", "debit", "amount dr"], credit: ["receipt", "credit (inr)", "credit", "paid", "amount cr"],
  total: ["total"], balance: ["balance", "running balance", "outstanding"],
};

export function vendorNameFrom(lines: string[]): string {
  const first = lines.map((l) => l.trim()).find((l) => l.length > 2) ?? "Unknown vendor";
  return first.replace(/\s*[-–]\s*(statement of account|account summary|customer statement|statement).*$/i, "").replace(/\s*(statement of account|customer statement)$/i, "").trim();
}

export function parseVendorExcel(sheets: Sheet[], ctx: { fileId: string; fileName: string }): { dataset: ParsedDataset; warnings: string[] } {
  let found: { sheet: Sheet; hdr: NonNullable<ReturnType<typeof detectHeader>> } | null = null;
  for (const s of sheets) {
    const hdr = detectHeader(s.rows, VENDOR_SPEC, { minHits: 4, required: ["date"] });
    if (hdr && (hdr.map.debit !== undefined || hdr.map.total !== undefined) && (!found || hdr.hits > found.hdr.hits)) found = { sheet: s, hdr };
  }
  if (!found) throw new ParseError("PARSE_FAILED", "Could not find a statement table (Date, Bill/Invoice No, Amount, Balance).", "Upload the vendor's statement as Excel, PDF or a clear photo.");
  const { sheet, hdr } = found;
  const m = hdr.map;
  const pre = sheet.rows.slice(0, hdr.row).map((r) => r.map(cellStr).filter(Boolean).join(" ")).filter(Boolean);
  const vendorName = vendorNameFrom(pre);
  const gstin = pre.join(" ").match(new RegExp(GSTIN_RE.source.replace(/^\^|\$$/g, ""), "g"))?.[0] ?? null;
  const raw: RawStmtRow[] = [];
  for (let i = hdr.row + 1; i < sheet.rows.length; i++) {
    const r = sheet.rows[i];
    const date = parseDate(r[m.date]);
    const docNoRaw = m.docNo !== undefined ? cellStr(r[m.docNo]) : "";
    const voucher = m.voucher !== undefined ? cellStr(r[m.voucher]) : "";
    const desc = m.desc !== undefined ? cellStr(r[m.desc]) : "";
    let debit = m.debit !== undefined ? parseAmount(r[m.debit]) : 0;
    let credit = m.credit !== undefined ? parseAmount(r[m.credit]) : 0;
    if (m.total !== undefined && m.debit === undefined) {
      const t = parseAmount(r[m.total]);
      if (t > 0) debit = t; else if (t < 0) credit = -t;
    }
    const isOpening = /opening/i.test(`${docNoRaw} ${voucher} ${desc}`);
    if (!date && !isOpening) continue;
    if (!isOpening && !debit && !credit) continue;
    let balance: number | null = null;
    if (m.balance !== undefined && cellStr(r[m.balance]) !== "") {
      const sign = drCrSign(r[m.balance]);
      const b = parseAmount(r[m.balance]);
      balance = sign === -1 ? -Math.abs(b) : b;
    }
    const looksLikePaymentRef = /^(payment|neft|rtgs|imps|utr)/i.test(docNoRaw);
    raw.push({
      date: date ?? "2026-10-01", docNo: looksLikePaymentRef || isOpening ? null : docNoRaw || null,
      description: isOpening ? "Opening balance" : desc || (looksLikePaymentRef ? docNoRaw : voucher), typeHint: `${voucher} ${m.type !== undefined ? cellStr(r[m.type]) : ""}`,
      debit, credit, balance, shipTo: m.shipTo !== undefined ? detectOutletFromText(cellStr(r[m.shipTo])) : null, where: { sheet: sheet.name, row: i + 1 },
    });
  }
  if (!raw.some((r) => r.debit || r.credit)) throw new ParseError("PARSE_FAILED", "The statement table has no transactions.");
  const ds = finalizeVendorStatement(raw, { fileId: ctx.fileId, fileName: ctx.fileName, vendorName, vendorGstin: gstin, mode: "local-excel", warnings: [], baseConfidence: 0.97 });
  return { dataset: ds, warnings: [] };
}
