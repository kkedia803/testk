import { COMPANY, PERIOD } from "../config/entity";
import { parseDate } from "../domain/dates";
import { parseAmount } from "../domain/money";
import { normInvoiceNo } from "../domain/normalise";
import type { GstInvoice, ParsedDataset } from "../domain/types";
import { ParseError } from "./errors";
import { normLabel } from "./header-detect";
import { cellStr, type Sheet } from "./sheet";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export function parseGstr2b(sheets: Sheet[], ctx: { fileId: string; fileName: string }): { dataset: ParsedDataset; warnings: string[] } {
  const sheet = sheets.find((s) => s.rows.slice(0, 15).some((r) => r.some((c) => normLabel(c) === "gstin of supplier")));
  if (!sheet) throw new ParseError("PARSE_FAILED", "Could not find a 'GSTIN of supplier' header in any sheet.", "Upload the GSTR-2B Excel downloaded from the GST portal (B2B sheet).");
  const hi = sheet.rows.findIndex((r) => r.some((c) => normLabel(c) === "gstin of supplier"));
  const top = sheet.rows[hi].map(normLabel);
  const sub = (sheet.rows[hi + 1] ?? []).map(normLabel);
  const labels = top.map((t, i) => (sub[i] ? sub[i] : t));
  const col = (...names: string[]) => labels.findIndex((l) => names.some((n) => l === n || l.startsWith(n)));
  const c = {
    gstin: col("gstin of supplier"), name: col("trade/legal name", "trade legal name"), inv: col("invoice number"), date: col("invoice date"), value: col("invoice value"),
    taxable: col("taxable value"), igst: col("integrated tax"), cgst: col("central tax"), sgst: col("state/ut tax", "state ut tax"), cess: col("cess"), itc: col("itc availability"),
  };
  if (c.gstin < 0 || c.inv < 0 || c.taxable < 0) throw new ParseError("PARSE_FAILED", "The B2B sheet is missing invoice number or taxable value columns.");
  const pre = sheet.rows.slice(0, hi).map((r) => r.map(cellStr).join(" ")).join(" ");
  const gstin = pre.match(/GSTIN\s*:\s*([0-9A-Z]{15})/)?.[1] ?? COMPANY.gstin;
  const pm = pre.match(/Tax period\s*:\s*([A-Za-z]+)\s+(\d{4})/i);
  const period = pm ? `${pm[2]}-${String(MONTHS.indexOf(pm[1].toLowerCase()) + 1).padStart(2, "0")}` : PERIOD;
  const invoices: GstInvoice[] = [];
  const seen = new Map<string, number>();
  for (let i = hi + 2; i < sheet.rows.length; i++) {
    const r = sheet.rows[i];
    const g = cellStr(r[c.gstin]);
    const inv = cellStr(r[c.inv]);
    if (!g || !inv) continue;
    const date = parseDate(r[c.date]);
    if (!date) continue;
    const igst = parseAmount(r[c.igst]), cgst = parseAmount(r[c.cgst]), sgst = parseAmount(r[c.sgst]), cess = c.cess >= 0 ? parseAmount(r[c.cess]) : 0;
    const taxable = parseAmount(r[c.taxable]);
    const norm = normInvoiceNo(inv);
    const base = `gst:2b:${g}:${norm}`;
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    invoices.push({
      id: n > 1 ? `${base}#${n}` : base, source: "gstr2b", supplierGstin: g, supplierName: cellStr(r[c.name]), invoiceNo: inv, invoiceNoNorm: norm, invoiceDate: date,
      taxable, igst, cgst, sgst, cess, total: c.value >= 0 ? parseAmount(r[c.value]) : taxable + igst + cgst + sgst + cess,
      itcAvailable: c.itc < 0 ? true : /^y/i.test(cellStr(r[c.itc])), period, outletId: null, ref: { fileId: ctx.fileId, fileName: ctx.fileName, sheet: sheet.name, row: i + 1 },
    });
  }
  if (!invoices.length) throw new ParseError("PARSE_FAILED", "No B2B invoices were found in the GSTR-2B file.");
  return { dataset: { kind: "gstr2b", fileId: ctx.fileId, gstin, period, invoices }, warnings: [] };
}
