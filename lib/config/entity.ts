import { makeGstin } from "../domain/gstin";
import type { OutletId, Platform } from "../domain/types";

export const PERIOD = "2026-10";
export const PERIOD_START = "2026-10-01";
export const PERIOD_END = "2026-10-31";
export const AS_OF = "2026-11-10"; // reporting date used for ageing (never Date.now() in the engine)
export const GSTR3B_DUE = "2026-11-20";

export const COMPANY = {
  name: "Saffron Spoon Hospitality Pvt Ltd",
  city: "Bengaluru, Karnataka",
  gstin: makeGstin("29AAKCS4821M1Z"),
  bank: "HDFC Bank",
  bankAccountMasked: "XXXX4821",
  bankLedger: "HDFC Bank Current A/c",
  openingBalancePaise: 84231540,
};

export interface OutletConfig {
  id: OutletId;
  name: string;
  short: string;
  swiggyRestId: string;
  zomatoResId: string;
  swiggyPerDay: number;
  zomatoPerDay: number;
  aovRupees: number;
  merchantMid: string;
}

export const OUTLETS: OutletConfig[] = [
  { id: "KOR", name: "Saffron Spoon – Koramangala", short: "Koramangala", swiggyRestId: "284711", zomatoResId: "19876543", swiggyPerDay: 38, zomatoPerDay: 30, aovRupees: 460, merchantMid: "77001" },
  { id: "IND", name: "Saffron Spoon – Indiranagar", short: "Indiranagar", swiggyRestId: "284905", zomatoResId: "19876601", swiggyPerDay: 26, zomatoPerDay: 22, aovRupees: 410, merchantMid: "77002" },
];

export const outletById = (id: OutletId) => OUTLETS.find((o) => o.id === id)!;

export interface PlatformConfig {
  id: Platform;
  name: string;
  legalName: string;
  gstin: string;
  interState: boolean;
  invoiceNo: string;
  receivableLedger: (o: OutletId) => string;
  feesLedger: (o: OutletId) => string;
  otherLedger: (o: OutletId) => string;
  salesLedger: (o: OutletId) => string;
  cycleCode: string;
  payoutWeekday: number; // 0 = Monday
}

export const PLATFORMS: Record<Platform, PlatformConfig> = {
  swiggy: {
    id: "swiggy",
    name: "Swiggy",
    legalName: "Bundl Technologies Pvt Ltd (simulated)",
    gstin: makeGstin("29AABCB9988L1Z"),
    interState: false,
    invoiceNo: "SWG/KA/2610/554120",
    receivableLedger: (o) => `Swiggy Receivable - ${outletById(o).short}`,
    feesLedger: (o) => `Swiggy Commission & Fees - ${outletById(o).short}`,
    otherLedger: (o) => `Swiggy Ad Spend & Other Deductions - ${outletById(o).short}`,
    salesLedger: (o) => `Sales - Swiggy - ${outletById(o).short}`,
    cycleCode: "SWG",
    payoutWeekday: 2,
  },
  zomato: {
    id: "zomato",
    name: "Zomato",
    legalName: "Zomato Ltd (simulated)",
    gstin: makeGstin("06AAACZ7654Q1Z"),
    interState: true,
    invoiceNo: "ZMT/HR/2026/10/88213",
    receivableLedger: (o) => `Zomato Receivable - ${outletById(o).short}`,
    feesLedger: (o) => `Zomato Commission & Fees - ${outletById(o).short}`,
    otherLedger: (o) => `Zomato Ads & Other Deductions - ${outletById(o).short}`,
    salesLedger: (o) => `Sales - Zomato - ${outletById(o).short}`,
    cycleCode: "ZOM",
    payoutWeekday: 3,
  },
};

export interface VendorConfig {
  key: string;
  name: string; // as printed on the vendor's own statement
  tallyLedger: string;
  aliases: string[];
  gstin: string;
  gstRateBps: number; // 0 / 500 / 1800
  expectsStatement: boolean;
}

export const VENDORS: VendorConfig[] = [
  { key: "FFA", name: "Fresh Farms Agro Pvt Ltd", tallyLedger: "Fresh Farms Agro", aliases: ["Fresh Farms Agro", "Fresh Farms"], gstin: makeGstin("29AABCF1234K1Z"), gstRateBps: 500, expectsStatement: true },
  { key: "CSF", name: "Coastal Seafoods", tallyLedger: "Coastal Seafoods", aliases: ["Coastal Seafoods"], gstin: makeGstin("29AAFFC5678L1Z"), gstRateBps: 500, expectsStatement: true },
  { key: "DDP", name: "DAILY DAIRY PRODUCTS PVT LTD", tallyLedger: "Daily Dairy Pdts", aliases: ["Daily Dairy Pdts", "Daily Dairy Products"], gstin: makeGstin("29AACCD2345M1Z"), gstRateBps: 0, expectsStatement: true },
  { key: "PRP", name: "PackRight Packaging Solutions", tallyLedger: "PackRight Packaging", aliases: ["PackRight Packaging"], gstin: makeGstin("29AAGCP3456N1Z"), gstRateBps: 1800, expectsStatement: true },
  { key: "SRT", name: "Spice Route Traders", tallyLedger: "Spice Route Traders", aliases: ["Spice Route Traders", "Spice Route"], gstin: makeGstin("29AAHFS4567P1Z"), gstRateBps: 500, expectsStatement: true },
  { key: "SGG", name: "Shree Ganesh Gas Agency", tallyLedger: "Shree Ganesh Gas", aliases: ["Shree Ganesh Gas", "Shri Ganesh Gas"], gstin: makeGstin("29AAIFS5678Q1Z"), gstRateBps: 1800, expectsStatement: true },
  { key: "UVG", name: "Urban Veggies", tallyLedger: "Urban Veggies", aliases: ["Urban Veggies"], gstin: makeGstin("29AAJFU6789R1Z"), gstRateBps: 0, expectsStatement: false },
  { key: "CPF", name: "CleanPro Facility Services", tallyLedger: "CleanPro Facility", aliases: ["CleanPro Facility"], gstin: makeGstin("29AAKCC7890S1Z"), gstRateBps: 1800, expectsStatement: false },
];

export const vendorByKey = (k: string) => VENDORS.find((v) => v.key === k);
export const vendorByGstin = (g: string) => VENDORS.find((v) => v.gstin === g);
