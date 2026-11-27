import { COMPANY } from "../config/entity";
import { detectOutletFromText, resolveParty } from "../config/resolve";
import { parseAmount } from "../domain/money";
import { parseDate } from "../domain/dates";
import { normInvoiceNo } from "../domain/normalise";
import type { LedgerEntry, LedgerLine, OutletId, ParsedDataset, VoucherType } from "../domain/types";
import { ParseError } from "./errors";
import { detectHeader } from "./header-detect";
import { cellStr, type Rows } from "./sheet";

const VOUCHER_TYPES: Record<string, VoucherType> = {
  sales: "Sales", purchase: "Purchase", receipt: "Receipt", payment: "Payment", journal: "Journal", contra: "Contra",
  "credit note": "Credit Note", "debit note": "Debit Note",
};
const UTR_RE = /\b[A-Z]{4}[A-Z0-9]{10,18}\b/;
const CYCLE_RE = /(SWG|ZOM)-(KOR|IND)-\d{4}W\d{2}/;

const DAYBOOK_SPEC = {
  date: ["date"], particulars: ["particulars"], vchType: ["vch type", "voucher type"], vchNo: ["vch no.", "vch no", "voucher no", "voucher no."],
  debit: ["debit amount", "debit"], credit: ["credit amount", "credit"], narration: ["narration"], costCentre: ["cost centre", "cost center"],
  billRef: ["bill ref", "reference no", "bill reference", "ref no"], gstin: ["party gstin", "gstin/uin", "gstin"],
};

function finishEntry(e: { date: string; type: VoucherType; no: string; party: string; drCr: "Dr" | "Cr"; amount: number; narration: string; costCentre: string; billRef: string; gstin: string; lines: LedgerLine[]; row: number }, fileId: string, fileName: string, sheet: string): LedgerEntry {
  const gstLines = e.lines.slice(1);
  const sum = (re: RegExp) => gstLines.filter((l) => re.test(l.ledger)).reduce((a, l) => a + l.debit - l.credit, 0);
  const cgst = sum(/cgst/i), sgst = sum(/sgst/i), igst = sum(/igst/i);
  let taxable = 0;
  if (e.type === "Purchase") taxable = gstLines.filter((l) => !/gst/i.test(l.ledger)).reduce((a, l) => a + l.debit, 0);
  else if (e.type === "Journal") taxable = gstLines.filter((l) => /commission/i.test(l.ledger)).reduce((a, l) => a + l.debit, 0);
  const resolved = resolveParty(e.party, e.gstin || null);
  const outletId: OutletId | null = detectOutletFromText(e.costCentre);
  return {
    id: `tally:${e.type}:${e.no}`, source: "tally", date: e.date, voucherType: e.type, voucherNo: e.no, partyLedger: e.party,
    partyKey: resolved.key, partyGstin: e.gstin || null, outletId, amount: e.amount, drCr: e.drCr,
    billRef: e.billRef || null, billRefNorm: e.billRef ? normInvoiceNo(e.billRef) : null, taxable, cgst, sgst, igst,
    utr: e.narration.match(UTR_RE)?.[0] ?? null, cycleRef: e.narration.match(CYCLE_RE)?.[0] ?? null, narration: e.narration,
    lines: e.lines, ref: { fileId, fileName, sheet, row: e.row },
  };
}

export function parseTallyDaybook(rows: Rows, ctx: { fileId: string; fileName: string; sheet: string }): { dataset: ParsedDataset; warnings: string[] } {
  const hdr = detectHeader(rows, DAYBOOK_SPEC, { minHits: 5, required: ["date", "particulars", "vchType", "vchNo"] });
  if (!hdr) throw new ParseError("PARSE_FAILED", "Could not find the Day Book header row (Date, Particulars, Vch Type, Vch No.).", "Export the Day Book in Excel format from TallyPrime.");
  const m = hdr.map;
  const warnings: string[] = [];
  const entries: LedgerEntry[] = [];
  let cur: Parameters<typeof finishEntry>[0] | null = null;
  const flush = () => { if (cur) entries.push(finishEntry(cur, ctx.fileId, ctx.fileName, ctx.sheet)); cur = null; };
  for (let i = hdr.row + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseDate(r[m.date]);
    const type = VOUCHER_TYPES[cellStr(r[m.vchType]).toLowerCase()];
    const particulars = cellStr(r[m.particulars]);
    const debit = parseAmount(r[m.debit]);
    const credit = parseAmount(r[m.credit]);
    if (date && cellStr(r[m.vchType])) {
      flush();
      if (!type) { warnings.push(`Row ${i + 1}: unknown voucher type '${cellStr(r[m.vchType])}' skipped.`); continue; }
      const drCr: "Dr" | "Cr" = debit > 0 ? "Dr" : "Cr";
      const amount = debit > 0 ? debit : credit;
      cur = {
        date, type, no: cellStr(r[m.vchNo]), party: particulars, drCr, amount, narration: cellStr(r[m.narration]), costCentre: cellStr(r[m.costCentre]),
        billRef: cellStr(r[m.billRef]), gstin: cellStr(r[m.gstin]), row: i + 1,
        lines: [{ ledger: particulars, debit: drCr === "Dr" ? amount : 0, credit: drCr === "Cr" ? amount : 0 }],
      };
    } else if (cur && particulars) {
      cur.lines.push({ ledger: particulars, debit, credit });
    }
  }
  flush();
  if (!entries.length) throw new ParseError("PARSE_FAILED", "No vouchers were found in the Day Book.");
  return { dataset: { kind: "tally_daybook", fileId: ctx.fileId, entries }, warnings };
}

const LEDGER_SPEC = { date: ["date"], particulars: ["particulars"], vchType: ["vch type", "voucher type"], vchNo: ["vch no.", "vch no"], debit: ["debit"], credit: ["credit"], balance: ["balance"] };

export function parseTallyLedger(rows: Rows, ctx: { fileId: string; fileName: string; sheet: string }): { dataset: ParsedDataset; warnings: string[] } {
  const hdr = detectHeader(rows, LEDGER_SPEC, { minHits: 5, required: ["date", "particulars", "vchType", "vchNo"] });
  if (!hdr) throw new ParseError("PARSE_FAILED", "Could not find the ledger header row (Date, Particulars, Vch Type, Vch No., Debit, Credit).");
  const m = hdr.map;
  const ledgerName = rows.slice(0, hdr.row).map((r) => cellStr(r[0])).find((s) => /^ledger\s*:/i.test(s))?.replace(/^ledger\s*:\s*/i, "") || COMPANY.bankLedger;
  const entries: LedgerEntry[] = [];
  for (let i = hdr.row + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseDate(r[m.date]);
    const type = VOUCHER_TYPES[cellStr(r[m.vchType]).toLowerCase()];
    if (!date || !type) continue;
    const debit = parseAmount(r[m.debit]);
    const credit = parseAmount(r[m.credit]);
    const amount = debit > 0 ? debit : credit;
    const party = cellStr(r[m.particulars]);
    const drCr: "Dr" | "Cr" = debit > 0 ? "Cr" : "Dr"; // party side is opposite of the bank side
    const no = cellStr(r[m.vchNo]);
    const lines: LedgerLine[] = [
      { ledger: party, debit: drCr === "Dr" ? amount : 0, credit: drCr === "Cr" ? amount : 0 },
      { ledger: ledgerName, debit, credit },
    ];
    entries.push(finishEntry({ date, type, no, party, drCr, amount, narration: "", costCentre: "", billRef: "", gstin: "", lines, row: i + 1 }, ctx.fileId, ctx.fileName, ctx.sheet));
  }
  if (!entries.length) throw new ParseError("PARSE_FAILED", "No ledger rows were found.");
  return { dataset: { kind: "tally_ledger", fileId: ctx.fileId, entries }, warnings: [] };
}
