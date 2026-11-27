import type { RulesConfig } from "../config/rules-config";
import type {
  BankTxn, GstInvoice, LedgerEntry, MatchResult, OutletKey, Paise, RecordStatus, SettlementCycle, SettlementRecord, VendorInvoice,
} from "../domain/types";

export interface DuplicateGroup { vendorKey: string; vendorName: string; docNoNorm: string; billRef: string; entries: LedgerEntry[] }
export interface VendorPair { entry: LedgerEntry; line: VendorInvoice; method: MatchResult["method"]; resultId: string; diff: Paise; kind: "invoice" | "payment" | "credit_note" }
export interface CycleBank { cycle: SettlementCycle; bank: BankTxn | null; resultId: string; method: MatchResult["method"] }
export interface CycleJournal { cycle: SettlementCycle; journal: LedgerEntry | null; resultId: string }
export interface BankPair { bank: BankTxn; entry: LedgerEntry; entryAmount: Paise; resultId: string; method: MatchResult["method"] }
export interface GstPair { books: GstInvoice; twoB: GstInvoice; method: MatchResult["method"]; resultId: string; suggested: boolean; diffs: { field: string; books: Paise; twoB: Paise }[] }
export type OrderAnomKind = "commission" | "tds" | "refund" | "duplicate" | "arith";
export interface OrderAnomaly { kind: OrderAnomKind; order: SettlementRecord; amount: Paise; detail: Record<string, string | number> }

export interface Facts {
  cfg: RulesConfig;
  results: MatchResult[];
  status: Map<string, { status: RecordStatus; resultId: string | null; note?: string }>;
  excluded: Set<string>;
  hasTally: boolean; hasBank: boolean; hasGst: boolean; hasOrders: boolean; hasVendors: boolean;
  bankRange: { from: string; to: string } | null;
  // vendors
  vendorsWithStatement: Set<string>;
  duplicates: DuplicateGroup[];
  vendorPairs: VendorPair[];
  vendorOrphanLines: VendorInvoice[];
  booksOrphanEntries: LedgerEntry[];
  // aggregators
  cycles: SettlementCycle[];
  cycleOrders: Map<string, SettlementRecord[]>;
  cycleBank: CycleBank[];
  cycleJournal: CycleJournal[];
  orderAnomalies: OrderAnomaly[];
  // bank <-> books
  bankPairs: BankPair[];
  bankOrphans: BankTxn[];
  entryOrphans: LedgerEntry[];
  // GST
  gstPairs: GstPair[];
  gstBooksOrphans: GstInvoice[];
  gst2bOrphans: GstInvoice[];
  gstInvalid: GstInvoice[];
  warnings: string[];
}

export const outletKey = (o: string | null | undefined): OutletKey => (o === "KOR" || o === "IND" ? o : "COMPANY");
