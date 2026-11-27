import { OUTLETS } from "../config/entity";
import { detectOutletFromText } from "../config/resolve";
import type { FileKind, OutletId } from "../domain/types";
import { ParseError } from "./errors";
import { readCsvRows, readWorkbookSheets, sheetText, type Rows, type Sheet } from "./sheet";

export type Container = "xlsx" | "csv" | "pdf" | "image";
export interface Classification { container: Container; mime: string; kind: FileKind | null; confidence: number; outletId: OutletId | null; reasons: string[] }

export function sniffContainer(bytes: Buffer, name: string): { container: Container; mime: string } {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!bytes.length) throw new ParseError("EMPTY_FILE", "The file is empty.");
  const h = bytes.subarray(0, 12);
  if (h[0] === 0x50 && h[1] === 0x4b) return { container: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11) return { container: "xlsx", mime: "application/vnd.ms-excel" };
  if (h.subarray(0, 4).toString("latin1") === "%PDF") return { container: "pdf", mime: "application/pdf" };
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return { container: "image", mime: "image/jpeg" };
  if (h.subarray(0, 4).toString("hex") === "89504e47") return { container: "image", mime: "image/png" };
  if (h.subarray(0, 4).toString("latin1") === "RIFF" && h.subarray(8, 12).toString("latin1") === "WEBP") return { container: "image", mime: "image/webp" };
  if (ext === "csv") {
    const sample = bytes.subarray(0, 2000);
    if (sample.includes(0)) throw new ParseError("UNREADABLE", "This CSV contains binary data and cannot be read.");
    return { container: "csv", mime: "text/csv" };
  }
  throw new ParseError("UNSUPPORTED_TYPE", `We accept XLSX, XLS, CSV, PDF, JPG, PNG. '.${ext || "unknown"}' isn't supported.`, "Export the report as Excel or CSV and upload again.");
}

const KW: Record<Exclude<FileKind, "vendor_statement">, string[]> = {
  tally_daybook: ["day book", "vch type", "vch no", "particulars", "narration", "cost centre"],
  tally_ledger: ["ledger:", "vch type", "vch no", "particulars", "debit", "credit"],
  swiggy_payout: ["order id", "payout cycle", "net payable", "commission %", "swiggy"],
  zomato_payout: ["res id", "net settlement amount", "settlement week", "zomato discount", "order id"],
  bank_statement: ["narration", "closing balance", "withdrawal", "deposit", "value dt"],
  gstr2b: ["gstin of supplier", "itc availability", "invoice details", "tax amount", "gstr-2b"],
};

export function scoreText(text: string): { kind: FileKind | null; confidence: number; reasons: string[] } {
  let best: { kind: FileKind; conf: number; hits: string[] } | null = null;
  for (const [kind, kws] of Object.entries(KW) as [Exclude<FileKind, "vendor_statement">, string[]][]) {
    const hits = kws.filter((k) => text.includes(k));
    const conf = hits.length / kws.length;
    if (!best || conf > best.conf) best = { kind, conf, hits };
  }
  if (best && best.conf >= 0.5) {
    // disambiguate tally day book vs ledger
    let kind = best.kind as FileKind;
    if ((kind === "tally_daybook" || kind === "tally_ledger") && text.includes("ledger:") && !text.includes("narration")) kind = "tally_ledger";
    else if (kind === "tally_ledger" && !text.includes("ledger:")) kind = "tally_daybook";
    return { kind, confidence: Math.min(1, best.conf + 0.1), reasons: best.hits.map((h) => `found '${h}'`) };
  }
  const vendorHits = ["statement", "ledger", "bill", "invoice", "balance", "outstanding", "account summary", "inv no", "opening bal"].filter((k) => text.includes(k));
  if (vendorHits.length >= 2) return { kind: "vendor_statement", confidence: Math.min(0.9, 0.4 + vendorHits.length * 0.1), reasons: vendorHits.map((h) => `found '${h}'`) };
  return { kind: null, confidence: best?.conf ?? 0, reasons: [] };
}

export function outletFromText(text: string): OutletId | null {
  for (const o of OUTLETS) if (text.includes(o.swiggyRestId) || text.includes(o.zomatoResId)) return o.id;
  return detectOutletFromText(text);
}

export interface Loaded { container: Container; mime: string; sheets?: Sheet[]; csv?: Rows }

export function classifyLoaded(l: Loaded, pdfText?: string): Classification {
  if (l.container === "image") return { container: "image", mime: l.mime, kind: "vendor_statement", confidence: 0.7, outletId: null, reasons: ["image files are treated as vendor statements"] };
  if (l.container === "pdf") {
    const t = (pdfText ?? "").toLowerCase();
    if (/statement|invoice|ledger/.test(t)) return { container: "pdf", mime: l.mime, kind: "vendor_statement", confidence: 0.85, outletId: null, reasons: ["PDF text looks like a vendor statement"] };
    return { container: "pdf", mime: l.mime, kind: "vendor_statement", confidence: 0.5, outletId: null, reasons: ["PDF with no recognisable text, treated as a vendor statement"] };
  }
  const sheets = l.sheets ?? [{ name: "CSV", rows: l.csv ?? [] }];
  const text = sheets.map((s) => sheetText(s.rows)).join("\n");
  const s = scoreText(text);
  return { container: l.container, mime: l.mime, kind: s.kind, confidence: s.confidence, outletId: outletFromText(text), reasons: s.reasons };
}

export function loadContainer(bytes: Buffer, c: { container: Container; mime: string }): Loaded {
  if (c.container === "xlsx") return { ...c, sheets: readWorkbookSheets(bytes) };
  if (c.container === "csv") return { ...c, csv: readCsvRows(bytes) };
  return c;
}
