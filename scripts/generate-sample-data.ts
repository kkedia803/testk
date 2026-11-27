// Deterministic generator for the synthetic October-2026 sample dataset.
// Usage: npm run generate:samples
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { buildWorld, SEED } from "./gen/world";
import * as W from "./gen/writers";
import { createRng } from "./gen/rng";
import { AS_OF, COMPANY, PERIOD, VENDORS } from "../lib/config/entity";
import type { OutletId } from "../lib/domain/types";

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "samples");
const money = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function main() {
  const w = buildWorld();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "invalid"), { recursive: true });
  const write = (name: string, data: Buffer | string) => fs.writeFileSync(path.join(OUT, name), data);

  type FileMeta = { name: string; kind: string; outletId: OutletId | null; autoLoad: boolean; description: string; contains: string[]; format: string };
  const files: FileMeta[] = [];
  const add = (name: string, data: Buffer | string, m: Omit<FileMeta, "name">) => { write(name, data); files.push({ name, ...m }); };

  add("tally_daybook_oct2026.xlsx", await W.tallyDaybookXlsx(w), { kind: "tally_daybook", outletId: null, autoLoad: true, format: "XLSX", description: "TallyPrime Day Book export for October 2026: purchases, payments, receipts and weekly aggregator settlement journals.", contains: ["V1", "V2", "V3", "V6", "G3", "G5", "A7", "A8", "A9"] });
  add("tally_hdfc_bank_ledger_oct2026.csv", W.tallyLedgerCsv(w), { kind: "tally_ledger", outletId: null, autoLoad: true, format: "CSV", description: "Tally ledger export for the HDFC bank account. Vouchers already in the Day Book are de-duplicated.", contains: [] });
  for (const o of ["KOR", "IND"] as OutletId[]) {
    const nm = o === "KOR" ? "koramangala" : "indiranagar";
    add(`swiggy_payout_${nm}_oct2026.xlsx`, await W.swiggyXlsx(w, o), { kind: "swiggy_payout", outletId: o, autoLoad: true, format: "XLSX", description: `Swiggy weekly payout report (summary + order level), ${nm}. Column layout is simulated.`, contains: o === "KOR" ? ["A3", "A5", "A9"] : ["A2", "A6", "N3"] });
    add(`zomato_settlement_${nm}_oct2026.csv`, W.zomatoCsv(w, o), { kind: "zomato_payout", outletId: o, autoLoad: true, format: "CSV", description: `Zomato settlement report (order level, ~26 columns), ${nm}. Column layout is simulated.`, contains: o === "KOR" ? ["A1", "A8"] : ["A4", "A7"] });
  }
  add("hdfc_statement_oct2026.csv", W.bankCsv(w), { kind: "bank_statement", outletId: null, autoLoad: true, format: "CSV", description: "HDFC-style current account statement for October 2026.", contains: ["A1", "A6", "A7", "N3"] });
  add("hdfc_statement_oct2026.xlsx", await W.bankXlsx(w), { kind: "bank_statement", outletId: null, autoLoad: false, format: "XLSX", description: "Same statement as XLSX. Uploading it after the CSV is rejected as a duplicate statement (demonstrates upload validation).", contains: [] });
  add("vendor_freshfarms_oct2026.pdf", await W.vendorPdf(w, "FFA"), { kind: "vendor_statement", outletId: null, autoLoad: true, format: "PDF", description: "Fresh Farms Agro statement of account (text-layer PDF).", contains: ["V1", "N2"] });
  add("vendor_coastal_seafoods_oct2026.pdf", await W.vendorPdf(w, "CSF"), { kind: "vendor_statement", outletId: null, autoLoad: true, format: "PDF", description: "Coastal Seafoods statement (text-layer PDF, no running balance).", contains: ["V2", "G2"] });
  add("vendor_dailydairy_oct2026.xlsx", await W.vendorXlsx(w, "DDP"), { kind: "vendor_statement", outletId: null, autoLoad: true, format: "XLSX", description: "Daily Dairy Products ledger statement.", contains: ["V3", "N4"] });
  add("vendor_packright_oct2026.xlsx", await W.vendorXlsx(w, "PRP"), { kind: "vendor_statement", outletId: null, autoLoad: true, format: "XLSX", description: "PackRight Packaging statement (merged title, text balances).", contains: ["V4", "G1"] });
  add("vendor_spiceroute_oct2026.xlsx", await W.vendorXlsx(w, "SRT"), { kind: "vendor_statement", outletId: null, autoLoad: true, format: "XLSX", description: "Spice Route Traders account summary (credit note shown as a negative total).", contains: ["V5", "V6", "G4", "G5", "N6"] });
  const photo = W.vendorPhoto(w);
  add("vendor_shreeganesh_gas_photo.jpg", photo.jpg, { kind: "vendor_statement", outletId: null, autoLoad: true, format: "JPG", description: "Phone photo of a printed Shree Ganesh Gas statement. Without an AI key a pre-recorded demo extraction is used (not live OCR).", contains: ["X1", "N1"] });
  add(`gstr2b_${COMPANY.gstin}_oct2026.xlsx`, await W.gstr2bXlsx(w), { kind: "gstr2b", outletId: null, autoLoad: true, format: "XLSX", description: "GSTR-2B (B2B) for October 2026, simulated portal layout.", contains: ["G1", "G2", "G3", "G4", "G5", "N5", "N7"] });

  // invalid samples
  fs.writeFileSync(path.join(OUT, "invalid", "meeting_notes.txt"), "Notes from founder call, 3 Nov.\n- chase Zomato about the short payment\n- ask CA about ITC\n");
  const rng = createRng(SEED + 1);
  const junk = Buffer.alloc(4096); for (let i = 0; i < junk.length; i++) junk[i] = Math.floor(rng.next() * 256);
  junk[0] = 0x50; junk[1] = 0x4b; junk[2] = 0x03; junk[3] = 0x04; // looks like a zip, is not a valid workbook
  fs.writeFileSync(path.join(OUT, "invalid", "corrupted_statement.xlsx"), junk);
  await new Promise<void>((resolve) => {
    const doc = new PDFDocument({ size: "A4", compress: false, info: { CreationDate: new Date("2026-11-01T00:00:00Z"), ModDate: new Date("2026-11-01T00:00:00Z") } });
    const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => { fs.writeFileSync(path.join(OUT, "invalid", "blank.pdf"), Buffer.concat(chunks)); resolve(); });
    doc.rect(60, 60, 400, 200).stroke(); doc.end(); // no text layer: a "scanned" PDF
  });

  // fixture for the photo (demo extraction)
  fs.mkdirSync(path.join(ROOT, "lib", "extraction", "fixtures"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "lib", "extraction", "fixtures", "photo-fixtures.json"), JSON.stringify(photo.fixture, null, 2) + "\n");

  // manifest
  const cashKinds = new Set(["recoverable", "itc_at_risk", "cash_at_risk"]);
  const byKind: Record<string, number> = {};
  let cashAtRisk = 0;
  for (const p of w.plants) {
    if (p.expectedStatus === "expected") continue;
    byKind[p.impactKind] = (byKind[p.impactKind] ?? 0) + p.impactPaise;
    if (cashKinds.has(p.impactKind)) cashAtRisk += p.impactPaise;
  }
  const counts = {
    orders: Object.fromEntries(["swiggy", "zomato"].flatMap((pl) => ["KOR", "IND"].map((o) => [`${pl}:${o}`, w.orders.filter((x) => x.platform === pl && x.outletId === o).length]))),
    vendorLines: Object.fromEntries(VENDORS.filter((v) => v.expectsStatement).map((v) => [v.key, w.statements[v.key].filter((l) => l.type !== "opening").length])),
    bankTxns: w.bank.length, tallyVouchers: w.tally.length, gstr2bRows: w.gst2b.length,
  };
  const manifest = {
    seed: SEED, period: PERIOD, asOf: AS_OF, entity: COMPANY.name, note: "All data is synthetic. Aggregator report column layouts are simulated. GSTINs are fake (checksum-valid only).",
    files, counts,
    bank: { openingPaise: w.bankOpening, closingPaise: w.bankClosing },
    expectedExceptions: w.plants.map((p) => ({ plantId: p.id, type: p.type, outletId: p.outletId, keys: p.keys, impactPaise: p.impactPaise, severity: p.severity, impactKind: p.impactKind, afterCorrection: p.afterCorrection, description: p.description, expected: p.expectedStatus === "expected" })),
    negativeControls: w.controls,
    totals: { cashAtRiskPaise: cashAtRisk, byImpactKind: byKind, exceptionCount: w.plants.length, actionable: w.plants.filter((p) => p.expectedStatus !== "expected").length },
  };
  write("manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  // the app imports a copy of the manifest (static, bundled)
  fs.mkdirSync(path.join(ROOT, "lib", "config"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "lib", "config", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  // docs
  const rows = w.plants.map((p) => `| ${p.id} | ${p.type} | ${p.outletId} | ${money(p.impactPaise)} | ${p.severity} | ${p.impactKind} | ${p.description} |`).join("\n");
  const ctl = w.controls.map((c) => `| ${c.id} | ${c.description} |`).join("\n");
  fs.mkdirSync(path.join(ROOT, "docs"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "docs", "PLANTED_DISCREPANCIES.md"), `# Planted discrepancies (generated)\n\nGenerated by \`npm run generate:samples\` from seed ${SEED}. Source of truth: \`public/samples/manifest.json\`.\n\nAll data is synthetic; aggregator report layouts are simulated.\n\n## Expected exceptions (${w.plants.length})\n\n| Id | Type | Outlet | Impact | Severity | Impact kind | What was planted |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows}\n\n**Cash at risk headline** (recoverable + ITC at risk + cash at risk): ${money(cashAtRisk)}\n\n## Negative controls (must NOT raise exceptions)\n\n| Id | Control |\n| --- | --- |\n${ctl}\n`);

  console.log(`Generated ${files.length} files in public/samples`);
  console.log(`Orders: ${JSON.stringify(counts.orders)}`);
  console.log(`Bank txns ${counts.bankTxns}, Tally vouchers ${counts.tallyVouchers}, 2B rows ${counts.gstr2bRows}`);
  console.log(`Planted exceptions ${w.plants.length}; cash at risk ${money(cashAtRisk)}`);
  for (const p of w.plants) console.log(`  ${p.id.padEnd(22)} ${p.type.padEnd(34)} ${money(p.impactPaise)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
