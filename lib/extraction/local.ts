import { getDocumentProxy } from "unpdf";
import { detectOutletFromText } from "../config/resolve";
import { GSTIN_RE } from "../domain/gstin";
import { parseDate } from "../domain/dates";
import { parseAmount } from "../domain/money";
import { detectHeader } from "../parsers/header-detect";
import { vendorNameFrom, VENDOR_SPEC } from "../parsers/vendor-excel";
import { ParseError } from "../parsers/errors";
import type { RawStmtRow } from "./rows";
import fixtures from "./fixtures/photo-fixtures.json";

interface TextItem { str: string; x: number; y: number }
export interface LocalOutput { vendorName: string; vendorGstin: string | null; rows: RawStmtRow[]; warnings: string[] }

/** Text-layer PDF extraction using item positions (x/y) to rebuild the table columns. */
export async function extractPdfLocal(bytes: Uint8Array): Promise<LocalOutput> {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new ParseError("UNREADABLE", "This PDF could not be opened. It may be corrupted or password-protected.");
  }
  const rows: RawStmtRow[] = [];
  const warnings: string[] = [];
  let preamble: string[] = [];
  let totalChars = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const items: TextItem[] = (tc.items as Array<{ str: string; transform: number[] }>)
      .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] }))
      .filter((i) => i.str.trim() !== "");
    totalChars += items.reduce((a, i) => a + i.str.length, 0);
    // group into lines by y (±2.5)
    const lines: { y: number; items: TextItem[] }[] = [];
    for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const l = lines.find((ln) => Math.abs(ln.y - it.y) <= 2.5);
      if (l) l.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    lines.forEach((l) => l.items.sort((a, b) => a.x - b.x));
    let header: { xs: number[]; map: Record<string, number>; idx: number } | null = null;
    for (let li = 0; li < lines.length; li++) {
      const labels = lines[li].items.map((i) => i.str);
      const hit = detectHeader([labels], VENDOR_SPEC, { minHits: 4, required: ["date"] });
      if (hit) { header = { xs: lines[li].items.map((i) => i.x), map: hit.map, idx: li }; break; }
    }
    if (!header) { preamble = preamble.concat(lines.map((l) => l.items.map((i) => i.str).join(" "))); continue; }
    preamble = preamble.concat(lines.slice(0, header.idx).map((l) => l.items.map((i) => i.str).join(" ")));
    const { xs, map } = header;
    for (let li = header.idx + 1; li < lines.length; li++) {
      const cols: string[] = xs.map(() => "");
      for (const it of lines[li].items) {
        let ci = 0;
        for (let k = 0; k < xs.length; k++) if (xs[k] <= it.x + 1.5) ci = k;
        cols[ci] = cols[ci] ? `${cols[ci]} ${it.str}` : it.str;
      }
      const isOpening = /opening/i.test(cols.join(" "));
      const date = parseDate(cols[map.date]);
      if (!date && !isOpening) continue;
      const docNoRaw = map.docNo !== undefined ? cols[map.docNo].trim() : "";
      const desc = map.desc !== undefined ? cols[map.desc].trim() : "";
      const typeHint = map.type !== undefined ? cols[map.type].trim() : "";
      const debit = map.debit !== undefined ? parseAmount(cols[map.debit]) : 0;
      const credit = map.credit !== undefined ? parseAmount(cols[map.credit]) : 0;
      if (!isOpening && !debit && !credit) { continue; }
      let conf = 0.9;
      if (map.balance !== undefined && cols[map.balance]) conf += 0.05;
      if (!isOpening && !docNoRaw && debit > 0) conf -= 0.2;
      rows.push({
        date: date ?? "2026-10-01", docNo: /^(utr|neft|payment)/i.test(docNoRaw) || isOpening ? null : docNoRaw || null,
        description: isOpening ? "Opening balance" : desc || docNoRaw, typeHint, debit, credit,
        balance: map.balance !== undefined && cols[map.balance] ? parseAmount(cols[map.balance]) : null,
        shipTo: map.shipTo !== undefined ? detectOutletFromText(cols[map.shipTo]) : null, confidence: Math.max(0.3, Math.min(0.99, conf)), where: { page: p },
      });
    }
  }
  if (totalChars < 20) throw new ParseError("UNREADABLE", "This PDF has no text layer (it looks scanned).", "Enable AI extraction (set ANTHROPIC_API_KEY) or upload the statement as Excel.");
  if (!rows.length) throw new ParseError("PARSE_FAILED", "No statement table was recognised in this PDF.", "Upload the statement as Excel or enable AI extraction.");
  const vendorName = vendorNameFrom(preamble);
  const gstin = preamble.join(" ").match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/)?.[0] ?? null;
  void GSTIN_RE;
  return { vendorName, vendorGstin: gstin, rows, warnings };
}

interface FixtureEntry { vendorName: string; vendorGstin: string; rows: { date: string | null; docType: RawStmtRow["docType"]; docNo: string | null; description: string; debit: number; credit: number; balance: number | null; confidence: number }[] }

/** Pre-recorded demo "extraction" for the bundled sample photo. NOT live OCR. */
export function lookupPhotoFixture(sha256: string): LocalOutput | null {
  const f = (fixtures as Record<string, FixtureEntry>)[sha256];
  if (!f) return null;
  return {
    vendorName: f.vendorName, vendorGstin: f.vendorGstin, warnings: [],
    rows: f.rows.map((r, i) => ({ date: r.date, docNo: r.docNo, description: r.description, docType: r.docType, debit: r.debit, credit: r.credit, balance: r.balance, shipTo: null, confidence: r.confidence, where: { row: i + 1 } })),
  };
}
