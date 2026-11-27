import { fnv1a } from "../domain/hash";
import { outletFromPlatformId, platformFromText } from "../config/resolve";
import { parseAmount } from "../domain/money";
import { parseDate } from "../domain/dates";
import type { BankTxn, ParsedDataset } from "../domain/types";
import { ParseError } from "./errors";
import { detectHeader } from "./header-detect";
import { cellStr, type Rows } from "./sheet";

const SPEC = {
  date: ["date", "txn date", "transaction date"], narration: ["narration", "description", "particulars", "transaction remarks"],
  ref: ["chq./ref.no.", "chq ref no", "chq/ref no", "chq./ref no.", "ref no", "reference", "ref no./cheque no."],
  valueDate: ["value dt", "value date"], withdrawal: ["withdrawal amt.", "withdrawal", "debit", "withdrawal amt"],
  deposit: ["deposit amt.", "deposit", "credit", "deposit amt"], balance: ["closing balance", "balance"],
};
const UTR_RE = /[A-Z]{4}[A-Z0-9]{10,18}/;

export function parseBank(rows: Rows, ctx: { fileId: string; fileName: string; sheet: string }): { dataset: ParsedDataset; warnings: string[] } {
  const hdr = detectHeader(rows, SPEC, { minHits: 5, required: ["date", "narration", "deposit", "withdrawal"] });
  if (!hdr) throw new ParseError("PARSE_FAILED", "Could not find a bank statement header (Date, Narration, Withdrawal, Deposit, Balance).", "Upload the statement as CSV or XLSX from net banking.");
  const m = hdr.map;
  const pre = rows.slice(0, hdr.row).map((r) => r.map(cellStr).join(","));
  const bank = /hdfc/i.test(pre.join(" ")) ? "HDFC Bank" : /icici/i.test(pre.join(" ")) ? "ICICI Bank" : /axis/i.test(pre.join(" ")) ? "Axis Bank" : "Bank";
  const acct = pre.join(" ").match(/A\/c No\s+([A-Za-z0-9]+)/i)?.[1] ?? "XXXX";
  const opening = parseAmount(pre.join(" ").match(/Opening Balance\s*:\s*([\d,\.\-]+)/i)?.[1]);
  const txns: BankTxn[] = [];
  const seen = new Map<string, number>();
  const warnings: string[] = [];
  for (let i = hdr.row + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseDate(r[m.date]);
    if (!date) continue;
    const narration = cellStr(r[m.narration]);
    const refNo = cellStr(r[m.ref]) || null;
    const withdrawal = parseAmount(r[m.withdrawal]);
    const deposit = parseAmount(r[m.deposit]);
    if (!withdrawal && !deposit) continue;
    const platform = platformFromText(narration);
    const base = `bank:${date}:${refNo ?? fnv1a(narration)}:${deposit || withdrawal}`;
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    txns.push({
      id: n > 1 ? `${base}#${n}` : base, source: "bank", date, valueDate: parseDate(r[m.valueDate]), narration, refNo,
      utr: narration.match(UTR_RE)?.[0] ?? (refNo && UTR_RE.test(refNo) ? refNo : null), withdrawal, deposit,
      balance: m.balance !== undefined ? parseAmount(r[m.balance]) : null, platform, outletId: platform ? outletFromPlatformId(narration) : null,
      ref: { fileId: ctx.fileId, fileName: ctx.fileName, sheet: ctx.sheet, row: i + 1 },
    });
  }
  if (!txns.length) throw new ParseError("PARSE_FAILED", "No transactions were found in the bank statement.");
  const closing = txns[txns.length - 1].balance ?? 0;
  const sumNet = txns.reduce((a, t) => a + t.deposit - t.withdrawal, 0);
  if (opening && Math.abs(opening + sumNet - closing) > 100) warnings.push(`Opening balance + transactions (${(opening + sumNet) / 100}) does not equal the closing balance (${closing / 100}).`);
  const fingerprint = fnv1a(txns.map((t) => `${t.date}|${t.deposit}|${t.withdrawal}|${t.balance}`).join(";"));
  return { dataset: { kind: "bank_statement", fileId: ctx.fileId, account: { bank, accountMasked: acct }, openingBalance: opening, closingBalance: closing, txns, fingerprint }, warnings };
}
