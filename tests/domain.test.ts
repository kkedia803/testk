import { describe, expect, it } from "vitest";
import { parseAmount } from "@/lib/domain/money";
import { parseDate, isoWeekId, dayDiff } from "@/lib/domain/dates";
import { normInvoiceNo, numericCore, isDigitTransposition } from "@/lib/domain/normalise";
import { partySimilarity } from "@/lib/domain/party";
import { gstinCheckDigit, isValidGstin, makeGstin } from "@/lib/domain/gstin";
import { formatINR, formatINRCompact } from "@/lib/domain/format";

describe("parseAmount", () => {
  it.each([
    ["1,23,456.78", 12345678], ["(1,234.00)", -123400], ["1,234.00 Dr", 123400], ["₹ 500", 50000], ["Rs. 12.5", 1250], ["-", 0], ["", 0], [12.34, 1234], ["INR 1,00,000", 10000000],
  ])("%s -> %s paise", (inp, out) => expect(parseAmount(inp)).toBe(out));
});

describe("parseDate", () => {
  it.each([
    ["14/10/2026", "2026-10-14"], ["14-10-2026", "2026-10-14"], ["14/10/26", "2026-10-14"], ["1-Oct-2026", "2026-10-01"], ["1-Oct-26", "2026-10-01"],
    ["14 Oct 2026, 08:42 PM", "2026-10-14"], ["2026-10-14", "2026-10-14"], [46309, "2026-10-14"],
  ])("%s", (inp, out) => expect(parseDate(inp as string | number)).toBe(out));
  it("rejects impossible dates", () => expect(parseDate("31/02/2026")).toBeNull());
  it("computes ISO weeks and day diffs", () => {
    expect(isoWeekId("2026-10-12")).toBe("2026W42");
    expect(isoWeekId("2026-10-01")).toBe("2026W40");
    expect(dayDiff("2026-10-28", "2026-10-31")).toBe(3);
  });
});

describe("invoice normalisation", () => {
  it("collapses FFA variants", () => {
    const a = normInvoiceNo("FFA/2526/0412"), b = normInvoiceNo("FFA/25-26/412"), c = normInvoiceNo("FFA-25-26-0412");
    expect(a).toBe("FFA412"); expect(b).toBe(a); expect(c).toBe(a);
  });
  it("does not strip a lone financial-year-like number", () => expect(normInvoiceNo("INV-2526")).toBe("2526"));
  it("numericCore", () => { expect(numericCore("SR-778")).toBe("778"); expect(numericCore("SRT/0778/25-26")).toBe("778"); });
  it("detects digit transposition", () => { expect(isDigitTransposition(12480, 12840)).toBe(true); expect(isDigitTransposition(12480, 12481)).toBe(false); });
});

describe("party matching", () => {
  it("resolves Daily Dairy aliases (N4)", () => expect(partySimilarity("Daily Dairy Pdts", "DAILY DAIRY PRODUCTS PVT LTD")).toBeGreaterThanOrEqual(0.8));
  it("keeps unrelated parties apart", () => expect(partySimilarity("Fresh Farms Agro", "Coastal Seafoods")).toBeLessThan(0.5));
});

describe("GSTIN + formatting", () => {
  it("round-trips the check digit", () => { const g = makeGstin("29AAKCS4821M1Z"); expect(isValidGstin(g)).toBe(true); expect(isValidGstin(g.slice(0, 14) + (gstinCheckDigit(g.slice(0, 14)) === "0" ? "1" : "0"))).toBe(false); });
  it("formats Indian currency", () => {
    expect(formatINR(12345600)).toBe("₹1,23,456.00");
    expect(formatINRCompact(456000 * 100 / 100 * 100)).toBe("₹4.56 L");
    expect(formatINRCompact(12300000 * 100)).toBe("₹1.23 Cr");
  });
});
