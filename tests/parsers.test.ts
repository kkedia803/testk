import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ingestBytes, classifyBytes } from "@/lib/parsers";
import { extractStatement } from "@/lib/extraction/provider";
import manifest from "@/lib/config/manifest.json";

const DIR = path.resolve(__dirname, "../public/samples");
const read = (n: string) => fs.readFileSync(path.join(DIR, n));

describe("classifier + parsers", () => {
  const expectKind: Record<string, string> = {};
  for (const f of manifest.files) expectKind[f.name] = f.kind;
  for (const f of manifest.files) {
    it(`classifies ${f.name} as ${f.kind}`, async () => {
      const c = await classifyBytes(read(f.name), f.name);
      expect(c.kind).toBe(f.kind);
    });
  }
  it("parses order counts exactly", async () => {
    const r = await ingestBytes({ bytes: read("swiggy_payout_koramangala_oct2026.xlsx"), name: "swiggy_payout_koramangala_oct2026.xlsx", fileId: "a" });
    expect(r.file.rowCount).toBe(manifest.counts.orders["swiggy:KOR"]);
    expect(r.file.outletId).toBe("KOR");
  });
  it("bank CSV and XLSX share a fingerprint (duplicate detection)", async () => {
    const a = (await ingestBytes({ bytes: read("hdfc_statement_oct2026.csv"), name: "a.csv", fileId: "a" })).dataset;
    const b = (await ingestBytes({ bytes: read("hdfc_statement_oct2026.xlsx"), name: "b.xlsx", fileId: "b" })).dataset;
    if (a.kind !== "bank_statement" || b.kind !== "bank_statement") throw new Error("kind");
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.closingBalance).toBe(manifest.bank.closingPaise);
  });
  it("extracts both PDFs locally", async () => {
    const ffa = await ingestBytes({ bytes: read("vendor_freshfarms_oct2026.pdf"), name: "ffa.pdf", fileId: "f" });
    expect(ffa.file.extractionMode).toBe("local-pdf");
    expect(ffa.file.rowCount).toBe(manifest.counts.vendorLines.FFA + 1);
    const csf = await ingestBytes({ bytes: read("vendor_coastal_seafoods_oct2026.pdf"), name: "csf.pdf", fileId: "c" });
    expect(csf.dataset.kind === "vendor_statement" && csf.dataset.vendorKey).toBe("CSF");
  });
  it("uses the pre-recorded fixture for the sample photo and flags low confidence", async () => {
    const r = await ingestBytes({ bytes: read("vendor_shreeganesh_gas_photo.jpg"), name: "p.jpg", fileId: "p" });
    expect(r.file.extractionMode).toBe("demo-fixture");
    expect(r.file.status).toBe("needs_review");
  });
  it("rejects invalid uploads with clear codes (FR-6)", async () => {
    await expect(ingestBytes({ bytes: read("invalid/meeting_notes.txt"), name: "meeting_notes.txt", fileId: "x" })).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
    await expect(ingestBytes({ bytes: read("invalid/corrupted_statement.xlsx"), name: "c.xlsx", fileId: "x" })).rejects.toMatchObject({ code: "UNREADABLE" });
    await expect(ingestBytes({ bytes: read("invalid/blank.pdf"), name: "blank.pdf", fileId: "x" })).rejects.toMatchObject({ code: "UNREADABLE" });
    await expect(ingestBytes({ bytes: Buffer.alloc(5 * 1024 * 1024), name: "big.csv", fileId: "x" })).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });
});

describe("AI extraction provider (FR-7)", () => {
  const fakeClient = (resp: unknown) => ({ messages: { create: async () => resp as never } });
  const good = { stop_reason: "tool_use", content: [{ type: "tool_use", input: { vendorName: "Acme", vendorGstin: null, rows: [{ date: "2026-10-02", docType: "invoice", docNo: "A-1", description: "x", debit: 100.5, credit: 0, balance: null, confidence: 0.9 }] } }] };
  it("maps Claude's structured output to rows", async () => {
    const out = await extractStatement({ bytes: read("vendor_shreeganesh_gas_photo.jpg"), mime: "image/jpeg", fileName: "p.jpg", sha256: "x" }, { client: fakeClient(good), aiEnabled: true });
    expect(out.mode).toBe("ai");
    expect(out.rows[0].debit).toBe(10050);
  });
  it("falls back to local extraction on refusal", async () => {
    const out = await extractStatement({ bytes: read("vendor_freshfarms_oct2026.pdf"), mime: "application/pdf", fileName: "f.pdf", sha256: "x" }, { client: fakeClient({ stop_reason: "refusal", content: [] }), aiEnabled: true });
    expect(out.mode).toBe("local-pdf");
    expect(out.warnings.join(" ")).toMatch(/fell back/);
  });
  it("without a key an unknown photo goes to manual entry", async () => {
    const out = await extractStatement({ bytes: Buffer.from([0xff, 0xd8, 0xff, 0]), mime: "image/jpeg", fileName: "p.jpg", sha256: "unknown" }, { aiEnabled: false });
    expect(out.mode).toBe("manual");
  });
});
