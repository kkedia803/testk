// Small factories used by rule examples (shown on the Rules page and run in Vitest).
import { DEFAULT_RULES_CONFIG } from "../../config/rules-config";
import { normInvoiceNo } from "../../domain/normalise";
import type { BankTxn, GstInvoice, LedgerEntry, SettlementCycle, SettlementRecord, VendorInvoice } from "../../domain/types";
import { emptyFacts } from "../recon";
import type { Facts } from "../facts";

const ref = { fileId: "ex", fileName: "example" };
export const newFacts = (): Facts => emptyFacts(DEFAULT_RULES_CONFIG);

export const mkEntry = (o: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id: "tally:Purchase:P-1", source: "tally", date: "2026-10-10", voucherType: "Purchase", voucherNo: "P-1", partyLedger: "Fresh Farms Agro", partyKey: "FFA", partyGstin: null, outletId: "KOR",
  amount: 1000000, drCr: "Cr", billRef: "FFA/2526/0412", billRefNorm: normInvoiceNo("FFA/2526/0412"), taxable: 0, cgst: 0, sgst: 0, igst: 0, utr: null, cycleRef: null, narration: "", lines: [], ref, ...o,
});
export const mkLine = (o: Partial<VendorInvoice> = {}): VendorInvoice => ({
  id: "vend:FFA:invoice:FFA412", source: "vendor", vendorKey: "FFA", vendorName: "Fresh Farms Agro Pvt Ltd", vendorGstin: null, date: "2026-10-10", docType: "invoice", docNo: "FFA/25-26/412", docNoNorm: "FFA412",
  description: "Tax invoice", debit: 1000000, credit: 0, balance: null, shipTo: "KOR", confidence: 0.97, extractionMode: "local-excel", edited: false, ref, ...o,
});
export const mkOrder = (o: Partial<SettlementRecord> = {}): SettlementRecord => ({
  id: "swiggy:KOR:1", source: "swiggy", platform: "swiggy", outletId: "KOR", platformOutletId: "284711", cycleId: "SWG-KOR-2026W42", cycleStart: "2026-10-12", cycleEnd: "2026-10-18", payoutDate: "2026-10-21", utr: "AXISN26294123456",
  orderId: "1", orderDate: "2026-10-14", status: "delivered", itemTotal: 50000, packaging: 2000, restaurantDiscount: 0, platformDiscount: 0, customerGst95: 2600, commissionRateBps: 2200, commission: 11440, commissionGst: 2059,
  pgCharges: 945, platformFee: 0, adSpend: 0, penalties: 0, refundDeduction: 0, otherAdjustments: 0, tds: 52, tcs: 0, netPayout: 52000 - 11440 - 2059 - 945 - 52, ref, ...o,
});
export const mkCycle = (o: Partial<SettlementCycle> = {}): SettlementCycle => ({
  id: "cycle:SWG-KOR-2026W42", platform: "swiggy", outletId: "KOR", cycleId: "SWG-KOR-2026W42", start: "2026-10-12", end: "2026-10-18", expectedPayoutDate: "2026-10-21", utr: "AXISN26294123456", orderCount: 1,
  gross: 52000, commission: 11440, commissionGst: 2059, tds: 52, tcs: 0, otherDeductions: 945, netPayout: 37504, orderIds: ["1"], ...o,
});
export const mkBank = (o: Partial<BankTxn> = {}): BankTxn => ({
  id: "bank:1", source: "bank", date: "2026-10-21", valueDate: "2026-10-21", narration: "NEFT CR SWG PAYOUT", refNo: null, utr: "AXISN26294123456", withdrawal: 0, deposit: 37504, balance: null, platform: "swiggy", outletId: "KOR", ref, ...o,
});
export const mkGst = (o: Partial<GstInvoice> = {}): GstInvoice => ({
  id: "gst:2b:G:SRT771", source: "gstr2b", supplierGstin: "29AAHFS4567P1ZA", supplierName: "Spice Route Traders", invoiceNo: "SRT/0771/25-26", invoiceNoNorm: "SRT771", invoiceDate: "2026-10-08", taxable: 1420000,
  igst: 0, cgst: 85200, sgst: 85200, cess: 0, total: 1590400, itcAvailable: true, period: "2026-10", outletId: "KOR", ref, ...o,
});
