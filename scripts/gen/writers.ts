// File writers for the synthetic sample data. All formats are SIMULATED look-alikes of real exports.
import ExcelJS from "exceljs";
import Papa from "papaparse";
import PDFDocument from "pdfkit";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { createHash } from "node:crypto";
import { COMPANY, OUTLETS, PLATFORMS, VENDORS, outletById } from "../../lib/config/entity";
import { fmtDDMMYYYY, fmtDDMonYYYY, MONTH_LONG } from "../../lib/domain/dates";
import { createRng } from "./rng";
import { orderGross, type World, type StmtLine, type CycleGT } from "./world";
import type { ISODate, OutletId, Paise, Platform } from "../../lib/domain/types";

const FIXED = new Date("2026-11-01T00:00:00Z");
const rs = (p: Paise) => Math.round(p) / 100;
const d2 = (p: Paise) => (p / 100).toFixed(2);
const dateCell = (iso: ISODate) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
/** Indian grouping 1,23,456.78 */
export function inr(p: Paise): string {
  const neg = p < 0; const abs = Math.abs(p);
  const whole = String(Math.floor(abs / 100)); const frac = String(abs % 100).padStart(2, "0");
  let g = whole.slice(-3); let rest = whole.slice(0, -3);
  while (rest.length > 0) { g = rest.slice(-2) + "," + g; rest = rest.slice(0, -2); }
  return `${neg ? "-" : ""}${g}.${frac}`;
}
const newWb = () => { const wb = new ExcelJS.Workbook(); wb.created = FIXED; wb.modified = FIXED; wb.creator = "Maitri Tech synthetic data generator"; return wb; };
const toBuf = async (wb: ExcelJS.Workbook) => Buffer.from(await wb.xlsx.writeBuffer());
const bold = (row: ExcelJS.Row) => { row.font = { bold: true }; };

// ---------- Tally ----------
export async function tallyDaybookXlsx(w: World): Promise<Buffer> {
  const wb = newWb(); const ws = wb.addWorksheet("Day Book");
  ws.addRow([COMPANY.name]).font = { bold: true, size: 14 };
  ws.addRow([COMPANY.city]);
  ws.addRow(["Day Book"]).font = { bold: true };
  ws.addRow(["1-Oct-2026 to 31-Oct-2026"]);
  ws.addRow([]);
  const head = ws.addRow(["Date", "Particulars", "Vch Type", "Vch No.", "Debit Amount", "Credit Amount", "Narration", "Cost Centre", "Bill Ref", "Party GSTIN"]); bold(head);
  for (const v of w.tally) {
    const r = ws.addRow([dateCell(v.date), v.party, v.type, v.no, v.partyDrCr === "Dr" ? rs(v.partyAmount) : null, v.partyDrCr === "Cr" ? rs(v.partyAmount) : null, v.narration, v.costCentre ? outletById(v.costCentre).short : null, v.billRef || null, v.gstin || null]);
    r.getCell(1).numFmt = "dd-mmm-yyyy"; r.font = { bold: true };
    for (const l of v.lines) ws.addRow([null, `    ${l.ledger}`, null, null, l.debit ? rs(l.debit) : null, l.credit ? rs(l.credit) : null]);
  }
  ws.columns = [{ width: 13 }, { width: 38 }, { width: 11 }, { width: 10 }, { width: 14 }, { width: 14 }, { width: 46 }, { width: 14 }, { width: 22 }, { width: 18 }];
  for (const c of [5, 6]) ws.getColumn(c).numFmt = "#,##0.00";
  return toBuf(wb);
}

export function tallyLedgerCsv(w: World): string {
  const rows: string[][] = [];
  let bal = COMPANY.openingBalancePaise;
  const vs = w.tally.filter((v) => v.touchesBank);
  for (const v of vs) {
    const bankLine = v.lines.find((l) => l.ledger === COMPANY.bankLedger)!;
    bal += bankLine.debit - bankLine.credit;
    rows.push([fmtDDMMYYYY(v.date, "-"), v.party, v.type, v.no, bankLine.debit ? d2(bankLine.debit) : "", bankLine.credit ? d2(bankLine.credit) : "", d2(bal)]);
  }
  const head = [`Ledger: ${COMPANY.bankLedger}`, "1-Oct-2026 to 31-Oct-2026", ""].join("\n");
  return head + "\n" + Papa.unparse([["Date", "Particulars", "Vch Type", "Vch No.", "Debit", "Credit", "Balance"], ...rows], { newline: "\n" }) + "\n";
}

// ---------- Aggregators ----------
const swCycleLabel = (c: CycleGT) => {
  const f = (iso: string) => { const [, m, d] = iso.split("-").map(Number); return `${d} ${MONTH_LONG[m - 1]}`; };
  return `${f(c.start)} - ${f(c.end)} 2026`;
};
export async function swiggyXlsx(w: World, outlet: OutletId): Promise<Buffer> {
  const o = outletById(outlet); const wb = newWb();
  const cycles = w.cycles.filter((c) => c.platform === "swiggy" && c.outletId === outlet).sort((a, b) => a.week - b.week);
  const s = wb.addWorksheet("Summary");
  bold(s.addRow(["Restaurant Name", "Restaurant ID", "Payout Cycle", "Payout Date", "UTR", "Total Orders", "Gross Order Value", "Total Deductions", "Net Payout"]));
  for (const c of cycles) {
    const gross = c.orders.reduce((a, x) => a + orderGross(x), 0);
    s.addRow([o.name, o.swiggyRestId, swCycleLabel(c), dateCell(c.payoutDate), c.utr, c.orders.length, rs(gross), rs(gross - c.net), rs(c.net)]);
  }
  s.getColumn(4).numFmt = "dd-mmm-yyyy"; s.columns.forEach((c) => (c.width = 18));
  const ws = wb.addWorksheet("Order Level");
  bold(ws.addRow(["Order ID", "Order Date", "Order Status", "Item Total", "Packaging Charges", "Restaurant Discount", "Swiggy Discount", "GST Collected u/s 9(5)", "Customer Payable", "Commission %", "Commission", "GST on Commission (18%)", "Payment Collection Charges", "Swiggy One Fee", "Cancellation Deduction", "Customer Refund Deduction", "Ad Spend", "TDS u/s 194O", "TCS u/s 52", "Net Payable", "Payout Cycle", "Payout Date", "UTR"]));
  for (const c of cycles) for (const x of c.orders) {
    const payable = x.status === "cancelled" ? 0 : x.itemTotal + x.packaging - x.restaurantDiscount - x.platformDiscount + x.customerGst95;
    ws.addRow([x.orderId, dateCell(x.orderDate), x.status === "cancelled" ? "Cancelled" : "Delivered", rs(x.itemTotal), rs(x.packaging), rs(x.restaurantDiscount), rs(x.platformDiscount), rs(x.customerGst95), rs(payable), x.commissionRateBps / 100, rs(x.commission), rs(x.commissionGst), rs(x.pgCharges), rs(x.platformFee), rs(x.penalties), rs(x.refundDeduction), rs(x.adSpend), rs(x.tds), rs(x.tcs), rs(x.netPayout), swCycleLabel(c), dateCell(c.payoutDate), c.utr]);
  }
  ws.getColumn(2).numFmt = "dd-mmm-yyyy"; ws.getColumn(22).numFmt = "dd-mmm-yyyy"; ws.columns.forEach((c) => (c.width = 16));
  return toBuf(wb);
}

const zDT = (iso: ISODate, orderId: string) => {
  const h = parseInt(createHash("md5").update(orderId).digest("hex").slice(0, 6), 16);
  const hour = 11 + (h % 12); const min = (h >> 4) % 60;
  const [y, m, d] = iso.split("-").map(Number);
  const ap = hour >= 12 ? "PM" : "AM"; const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${d} ${MONTH_LONG[m - 1]} ${y}, ${String(h12).padStart(2, "0")}:${String(min).padStart(2, "0")} ${ap}`;
};
export function zomatoCsv(w: World, outlet: OutletId): string {
  const o = outletById(outlet);
  const rows: (string | number)[][] = [["Res ID", "Res Name", "Order ID", "Order Date Time", "Order Status", "Settlement Week", "Payout Date", "UTR Number", "Subtotal", "Packaging Charge", "Res Discount", "Zomato Discount", "Customer Taxes (Paid by Zomato u/s 9(5))", "Gross Amount", "Commission Rate", "Commission Value", "Payment Gateway Fee", "Service Fee", "Tax on Service & Commission", "Ads Deduction", "Customer Compensation", "Refund Deduction", "TDS 194O", "TCS", "Net Settlement Amount", "Remarks"]];
  for (const c of w.cycles.filter((x) => x.platform === "zomato" && x.outletId === outlet).sort((a, b) => a.week - b.week)) {
    for (const x of c.orders) {
      rows.push([o.zomatoResId, o.name, x.orderId, zDT(x.orderDate, x.orderId), x.status === "cancelled" ? "Cancelled" : "Delivered", `Week ${c.week} (${swCycleLabel(c)})`, fmtDDMonYYYY(c.payoutDate).replace(/-/g, " "), c.utr, d2(x.itemTotal), d2(x.packaging), d2(x.restaurantDiscount), d2(x.platformDiscount), d2(x.customerGst95), d2(orderGross(x)), `${(x.commissionRateBps / 100).toFixed(2)}%`, d2(x.commission), d2(x.pgCharges), d2(x.platformFee), d2(x.commissionGst), d2(x.adSpend), d2(x.penalties), d2(x.refundDeduction), d2(x.tds), d2(x.tcs), d2(x.netPayout), x.status === "cancelled" ? "Cancelled by customer" : ""]);
    }
  }
  return Papa.unparse(rows, { newline: "\n" }) + "\n";
}

// ---------- Bank ----------
const bankHeader = ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"];
const ddmmyy = (iso: ISODate) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y.slice(2)}`; };
export function bankRows(w: World) {
  return w.bank.map((b) => [ddmmyy(b.date), b.narration, b.ref, ddmmyy(b.date), b.withdrawal ? d2(b.withdrawal) : "", b.deposit ? d2(b.deposit) : "", d2(b.balance ?? 0)]);
}
export function bankCsv(w: World): string {
  const head = ["HDFC BANK LTD.", `Account Statement - A/c No ${COMPANY.bankAccountMasked} - ${COMPANY.name}`, "Statement From : 01/10/2026 To : 31/10/2026", `Opening Balance : ${inr(w.bankOpening)}`, ""].join("\n");
  return head + "\n" + Papa.unparse([bankHeader, ...bankRows(w)], { newline: "\n" }) + "\n";
}
export async function bankXlsx(w: World): Promise<Buffer> {
  const wb = newWb(); const ws = wb.addWorksheet("Statement");
  ws.addRow(["HDFC BANK LTD."]).font = { bold: true };
  ws.addRow([`Account Statement - A/c No ${COMPANY.bankAccountMasked} - ${COMPANY.name}`]);
  ws.addRow(["Statement From : 01/10/2026 To : 31/10/2026"]);
  ws.addRow([`Opening Balance : ${inr(w.bankOpening)}`]);
  ws.addRow([]);
  bold(ws.addRow(bankHeader));
  for (const r of bankRows(w)) ws.addRow(r.map((v, i) => (i >= 4 && v !== "" ? Number(v) : v)));
  ws.columns = [{ width: 10 }, { width: 70 }, { width: 22 }, { width: 10 }, { width: 16 }, { width: 16 }, { width: 18 }];
  return toBuf(wb);
}

// ---------- GSTR-2B ----------
export async function gstr2bXlsx(w: World): Promise<Buffer> {
  const wb = newWb();
  const rm = wb.addWorksheet("Read me");
  ["Goods and Services Tax - GSTR-2B (simulated sample)", "This workbook mimics the structure of the GSTR-2B Excel download for demonstration only.", "All GSTINs and invoices are synthetic."].forEach((t) => rm.addRow([t]));
  const sum = wb.addWorksheet("ITC Available");
  bold(sum.addRow(["Summary - ITC Available (simulated)"]));
  const itc = w.gst2b.reduce((a, r) => ({ ig: a.ig + r.igst, cg: a.cg + r.cgst, sg: a.sg + r.sgst }), { ig: 0, cg: 0, sg: 0 });
  sum.addRow(["Heading", "Integrated Tax(₹)", "Central Tax(₹)", "State/UT Tax(₹)"]);
  sum.addRow(["Inward supplies from registered persons (B2B)", rs(itc.ig), rs(itc.cg), rs(itc.sg)]);
  const ws = wb.addWorksheet("B2B");
  ws.addRow(["Goods and Services Tax - GSTR-2B"]).font = { bold: true, size: 13 };
  ws.addRow([`GSTIN : ${COMPANY.gstin}`]);
  ws.addRow([`Legal name : ${COMPANY.name}`]);
  ws.addRow(["Tax period : October 2026"]);
  const top = ws.addRow(["GSTIN of supplier", "Trade/Legal name", "Invoice details", null, null, null, "Place of supply", "Supply Attract Reverse Charge", "Taxable Value (₹)", "Tax Amount", null, null, null, "GSTR-1/IFF/GSTR-5 Period", "GSTR-1/IFF/GSTR-5 Filing Date", "ITC Availability", "Reason", "Applicable % of Tax Rate", "Source", "IRN", "IRN Date"]);
  const sub = ws.addRow([null, null, "Invoice number", "Invoice type", "Invoice Date", "Invoice Value(₹)", null, null, null, "Integrated Tax(₹)", "Central Tax(₹)", "State/UT Tax(₹)", "Cess(₹)", null, null, null, null, null, null, null, null]);
  bold(top); bold(sub);
  for (const c of [1, 2, 7, 8, 9, 14, 15, 16, 17, 18, 19, 20, 21]) ws.mergeCells(5, c, 6, c);
  ws.mergeCells(5, 3, 5, 6); ws.mergeCells(5, 10, 5, 13);
  for (const r of w.gst2b) {
    const rate = r.taxable ? Math.round(((r.igst + r.cgst + r.sgst) / r.taxable) * 100) : 0;
    ws.addRow([r.gstin, r.name, r.invoiceNo, "Regular", fmtDDMMYYYY(r.date, "-"), rs(r.value), r.gstin.startsWith("06") ? "Karnataka" : "Karnataka", "No", rs(r.taxable), rs(r.igst), rs(r.cgst), rs(r.sgst), rs(r.cess), "Oct-2026", "11-11-2026", "Yes", null, `${rate}%`, "e-Invoice", null, null]);
  }
  ws.columns.forEach((c) => (c.width = 18));
  const cdn = wb.addWorksheet("B2B-CDNR");
  cdn.addRow(["Credit/Debit notes (none in this sample)"]);
  return toBuf(wb);
}

// ---------- Vendor statements ----------
const stmt = (w: World, key: string) => w.statements[key];
const stmtDesc = (l: StmtLine) => l.description;

export async function vendorXlsx(w: World, key: "DDP" | "PRP" | "SRT"): Promise<Buffer> {
  const v = VENDORS.find((x) => x.key === key)!; const lines = stmt(w, key);
  const wb = newWb(); const ws = wb.addWorksheet("Statement");
  if (key === "DDP") {
    ws.addRow([v.name]).font = { bold: true, size: 14 };
    ws.addRow([`Customer ledger statement - ${COMPANY.name}`]);
    ws.addRow([`GSTIN ${v.gstin} | Period 01-Oct-2026 to 31-Oct-2026`]);
    ws.addRow([]);
    bold(ws.addRow(["Date", "Bill No", "Description", "Bill Amount", "Receipt", "Balance"]));
    for (const l of lines) ws.addRow([l.date ? dateCell(l.date) : null, l.docNo, l.type === "opening" ? "Opening Balance" : stmtDesc(l), l.debit ? rs(l.debit) : null, l.credit ? rs(l.credit) : null, rs(l.balance)]);
    ws.getColumn(1).numFmt = "dd-mm-yyyy";
  } else if (key === "PRP") {
    ws.mergeCells("A1:F1"); ws.getCell("A1").value = `${v.name} - Statement of Account`; ws.getCell("A1").font = { bold: true, size: 14 };
    ws.mergeCells("A2:F2"); ws.getCell("A2").value = `Customer: ${COMPANY.name} | GSTIN ${v.gstin}`;
    ws.mergeCells("A3:F3"); ws.getCell("A3").value = "Period: 01-Oct-2026 to 31-Oct-2026";
    ws.addRow([]);
    bold(ws.addRow(["Txn Date", "Voucher", "Invoice #", "Debit (INR)", "Credit (INR)", "Running Balance"]));
    for (const l of lines) ws.addRow([l.date ? dateCell(l.date) : null, l.type === "opening" ? "Opening Balance" : l.type === "invoice" ? "SI" : "RCPT", l.docNo, l.debit ? rs(l.debit) : null, l.credit ? rs(l.credit) : null, `${inr(l.balance)} Dr`]);
    ws.getColumn(1).numFmt = "dd-mmm-yy";
  } else {
    ws.addRow([`${v.name} - Account Summary`]).font = { bold: true, size: 14 };
    ws.addRow([`Party: ${COMPANY.name}`]);
    ws.addRow([]);
    bold(ws.addRow(["Inv Date", "Inv No", "Taxable", "GST", "Total", "Paid", "Outstanding"]));
    for (const l of lines) {
      if (l.type === "opening") ws.addRow([dateCell("2026-10-01"), "OPENING BAL", null, null, null, null, rs(l.balance)]);
      else if (l.type === "invoice") ws.addRow([dateCell(l.date!), l.docNo, rs(l.taxable ?? 0), rs(l.gst ?? 0), rs(l.total ?? l.debit), null, rs(l.balance)]);
      else if (l.type === "credit_note") ws.addRow([dateCell(l.date!), l.docNo, null, null, -rs(l.credit), null, rs(l.balance)]);
      else ws.addRow([dateCell(l.date!), l.description.replace("Payment received ", "PAYMENT "), null, null, null, rs(l.credit), rs(l.balance)]);
    }
    ws.getColumn(1).numFmt = "dd-mm-yyyy";
  }
  ws.columns.forEach((c) => (c.width = 20));
  return toBuf(wb);
}

export function vendorPdf(w: World, key: "FFA" | "CSF"): Promise<Buffer> {
  const v = VENDORS.find((x) => x.key === key)!; const lines = stmt(w, key);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36, compress: false, info: { Title: `${v.name} statement`, Author: v.name, CreationDate: FIXED, ModDate: FIXED } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    doc.font("Helvetica-Bold").fontSize(15).text(v.name, 36, 40);
    doc.font("Helvetica").fontSize(9).text(key === "FFA" ? "Statement of Account" : "Customer Statement", 36, 62);
    doc.text(`GSTIN: ${v.gstin}`, 36, 76).text(`Customer: ${COMPANY.name}`, 36, 90).text("Period: 01-Oct-2026 to 31-Oct-2026", 36, 104);
    const cols = key === "FFA"
      ? [["Date", 36], ["Particulars", 108], ["Ref No", 300], ["Debit", 380], ["Credit", 446], ["Balance", 512]] as [string, number][]
      : [["Doc Date", 36], ["Doc No", 108], ["Type", 200], ["Delivery To", 276], ["Amount Dr", 400], ["Amount Cr", 480]] as [string, number][];
    let y = 140;
    doc.font("Helvetica-Bold").fontSize(9);
    cols.forEach(([t, x]) => doc.text(t, x, y, { lineBreak: false }));
    doc.moveTo(36, y + 14).lineTo(560, y + 14).stroke();
    y += 22; doc.font("Helvetica").fontSize(9);
    for (const l of lines) {
      const date = l.date ? fmtDDMonYYYY(l.date) : "";
      if (key === "FFA") {
        const vals = [date, l.type === "opening" ? "Opening balance" : l.type === "invoice" ? "Tax invoice" : l.type === "payment" ? "Payment received (NEFT)" : "Credit note", l.docNo ?? "", l.debit ? inr(l.debit) : "", l.credit ? inr(l.credit) : "", inr(l.balance)];
        vals.forEach((t, i) => doc.text(t, cols[i][1], y, { lineBreak: false }));
      } else {
        if (l.type === "opening") continue;
        const type = l.type === "invoice" ? "INV" : l.type === "payment" ? "PMT" : "CN";
        const vals = [date, l.docNo ?? (l.type === "payment" ? l.description.replace("Payment received NEFT ", "UTR ") : ""), type, l.shipTo ? outletById(l.shipTo).short : "", l.debit ? inr(l.debit) : "", l.credit ? inr(l.credit) : ""];
        vals.forEach((t, i) => doc.text(t, cols[i][1], y, { lineBreak: false, width: i === 1 ? 90 : undefined }));
      }
      y += 18;
    }
    const last = lines[lines.length - 1];
    doc.moveTo(36, y + 4).lineTo(560, y + 4).stroke();
    doc.font("Helvetica-Bold").text(key === "FFA" ? `Closing balance (Rs.): ${inr(last.balance)} Dr` : "End of statement", 36, y + 12);
    doc.font("Helvetica").fontSize(8).text("System generated statement. Synthetic sample for demonstration.", 36, 790);
    doc.end();
  });
}

// ---------- Photo of a printed statement ----------
export interface PhotoRow { date: ISODate | null; docType: "opening" | "invoice" | "payment"; docNo: string | null; description: string; debit: Paise; credit: Paise; balance: Paise }
export function photoPrintedRows(w: World): PhotoRow[] {
  const lines = stmt(w, "SGG"); const rows: PhotoRow[] = []; let bal = 0;
  for (const l of lines) {
    let debit = l.debit;
    if (l.docNo === "SGG-1043") debit = 944060; // vendor prints ₹9,440.60 (N1)
    if (l.type === "opening") bal = l.balance; else bal += debit - l.credit;
    rows.push({ date: l.date, docType: l.type === "opening" ? "opening" : l.type === "invoice" ? "invoice" : "payment", docNo: l.docNo, description: l.type === "opening" ? "Opening Balance" : l.type === "invoice" ? "LPG commercial cylinders" : "Payment received", debit, credit: l.credit, balance: bal });
  }
  return rows;
}

export function vendorPhoto(w: World): { jpg: Buffer; sha256: string; fixture: Record<string, unknown> } {
  const rng = createRng(77031);
  const W = 1600, H = 2100;
  const font = GlobalFonts.has("Liberation Sans") ? "Liberation Sans" : GlobalFonts.families[0]?.family ?? "sans-serif";
  const page = createCanvas(W, H); const g = page.getContext("2d");
  g.fillStyle = "#ece6d6"; g.fillRect(0, 0, W, H);
  // paper sheet (rotated)
  g.save(); g.translate(W / 2, H / 2); g.rotate((-2.5 * Math.PI) / 180);
  g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = 40; g.shadowOffsetX = 10; g.shadowOffsetY = 14;
  g.fillStyle = "#fbf8ef"; g.fillRect(-690, -940, 1380, 1880); g.shadowColor = "transparent";
  g.fillStyle = "#1d2a4a"; g.font = `bold 52px "${font}"`; g.textAlign = "center"; g.fillText("SHREE GANESH GAS AGENCY", 0, -850);
  g.font = `28px "${font}"`; g.fillStyle = "#2b2b2b"; g.fillText("Customer Statement – Oct 2026", 0, -800);
  g.font = `24px "${font}"`; g.fillText(`GSTIN ${VENDORS.find((v) => v.key === "SGG")!.gstin}   |   Authorised LPG distributor`, 0, -760);
  g.textAlign = "left"; g.fillText(`Customer: ${COMPANY.name}`, -620, -700);
  const colX = [-620, -440, -40, 190, 450]; const heads = ["Date", "Bill No", "Cylinders", "Amount (Rs.)", "Paid (Rs.)"];
  g.strokeStyle = "#3a3a3a"; g.lineWidth = 3; let y = -640;
  g.font = `bold 28px "${font}"`; heads.forEach((h, i) => g.fillText(h, colX[i], y)); y += 16; g.beginPath(); g.moveTo(-640, y); g.lineTo(650, y); g.stroke();
  g.font = `28px "${font}"`; g.lineWidth = 1.5;
  const printed = photoPrintedRows(w);
  const cyl: Record<string, number> = { "SGG-1043": 8, "SGG-1051": 4, "SGG-1058": 5 };
  for (const r of printed) {
    y += 62;
    const date = r.date ? fmtDDMMYYYY(r.date, "/") : "01/10/2026";
    g.fillText(date, colX[0], y);
    g.fillText(r.docType === "opening" ? "Opening Bal" : r.docNo ?? "-", colX[1], y);
    g.fillText(r.docNo && cyl[r.docNo] ? String(cyl[r.docNo]) : "", colX[2], y);
    g.fillText(r.docType === "opening" ? inr(r.balance) : r.debit ? inr(r.debit) : "", colX[3], y);
    g.fillText(r.credit ? inr(r.credit) : "", colX[4], y);
    g.beginPath(); g.moveTo(-640, y + 22); g.lineTo(650, y + 22); g.stroke();
  }
  y += 100; g.font = `bold 30px "${font}"`; g.fillText(`Balance due (Rs.): ${inr(printed[printed.length - 1].balance)}`, -620, y);
  g.font = `italic 24px "${font}"`; g.fillStyle = "#555"; g.fillText("Checked & signed – Proprietor", 260, y + 120);
  g.restore();
  // vignette + noise
  const vg = g.createRadialGradient(W / 2, H / 2, 600, W / 2, H / 2, 1300); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.28)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = Math.floor((rng.next() - 0.5) * 14); d[i] = Math.max(0, Math.min(255, d[i] + n)); d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n)); d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n)); }
  g.putImageData(img, 0, 0);
  const jpg = Buffer.from(page.toBuffer("image/jpeg", 82));
  const sha256 = createHash("sha256").update(jpg).digest("hex");
  // What the demo extractor "reads" from the photo (pre-recorded; NOT live OCR). SGG-1051 is mis-read as 4,726 at confidence 0.58 (plant X1).
  const conf: Record<string, number> = { "SGG-1043": 0.86, "SGG-1051": 0.58, "SGG-1058": 0.91 };
  const rows = printed.filter((r) => r.docType !== "opening").map((r) => ({
    date: r.date, docType: r.docType, docNo: r.docNo, description: r.description,
    debit: r.docNo === "SGG-1051" ? 472600 : r.debit, credit: r.credit, balance: null as number | null,
    confidence: r.docNo ? conf[r.docNo] ?? 0.85 : 0.88,
  }));
  const vendor = VENDORS.find((v) => v.key === "SGG")!;
  return { jpg, sha256, fixture: { [sha256]: { vendorName: vendor.name, vendorGstin: vendor.gstin, openingBalance: printed[0].balance, rows } } };
}

export { OUTLETS, PLATFORMS };
export type { Platform };
