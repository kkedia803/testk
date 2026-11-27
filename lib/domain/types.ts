// Canonical data model shared by parsers, engine and UI. Isomorphic: no node:* imports.

export type Paise = number; // integer, always. 1 rupee = 100 paise
export type ISODate = string; // 'YYYY-MM-DD'
export type OutletId = "KOR" | "IND";
export type OutletKey = OutletId | "COMPANY";
export type Platform = "swiggy" | "zomato";
export type SourceKind = "tally" | "vendor" | "swiggy" | "zomato" | "bank" | "gstr2b";
export type FileKind =
  | "tally_daybook"
  | "tally_ledger"
  | "swiggy_payout"
  | "zomato_payout"
  | "bank_statement"
  | "gstr2b"
  | "vendor_statement";
export type ReconId = "vendor" | "aggregator" | "gst";
export type ExtractionMode = "ai" | "local-excel" | "local-pdf" | "demo-fixture" | "manual";

export interface SourceRef {
  fileId: string;
  fileName: string;
  sheet?: string;
  row?: number;
  page?: number;
}

export interface LedgerLine {
  ledger: string;
  debit: Paise;
  credit: Paise;
}

export type VoucherType =
  | "Sales"
  | "Purchase"
  | "Receipt"
  | "Payment"
  | "Journal"
  | "Contra"
  | "Credit Note"
  | "Debit Note";

export interface LedgerEntry {
  id: string;
  source: "tally";
  date: ISODate;
  voucherType: VoucherType;
  voucherNo: string;
  partyLedger: string;
  partyKey: string | null;
  partyGstin: string | null;
  outletId: OutletId | null;
  amount: Paise;
  drCr: "Dr" | "Cr";
  billRef: string | null;
  billRefNorm: string | null;
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  utr: string | null;
  cycleRef: string | null;
  narration: string;
  lines: LedgerLine[];
  ref: SourceRef;
}

export type VendorDocType = "invoice" | "payment" | "credit_note" | "debit_note" | "opening" | "other";

export interface VendorInvoice {
  id: string;
  source: "vendor";
  vendorKey: string;
  vendorName: string;
  vendorGstin: string | null;
  date: ISODate | null;
  docType: VendorDocType;
  docNo: string | null;
  docNoNorm: string | null;
  description: string;
  debit: Paise; // vendor's perspective: debit = we owe (invoice)
  credit: Paise; // payment / credit note
  balance: Paise | null;
  shipTo: OutletId | null;
  confidence: number;
  extractionMode: ExtractionMode;
  edited: boolean;
  ref: SourceRef;
}

export interface SettlementRecord {
  id: string;
  source: Platform;
  platform: Platform;
  outletId: OutletId;
  platformOutletId: string;
  cycleId: string;
  cycleStart: ISODate;
  cycleEnd: ISODate;
  payoutDate: ISODate;
  utr: string | null;
  orderId: string;
  orderDate: ISODate;
  status: "delivered" | "cancelled" | "refunded";
  itemTotal: Paise;
  packaging: Paise;
  restaurantDiscount: Paise;
  platformDiscount: Paise;
  customerGst95: Paise;
  commissionRateBps: number;
  commission: Paise;
  commissionGst: Paise;
  pgCharges: Paise;
  platformFee: Paise;
  adSpend: Paise;
  penalties: Paise;
  refundDeduction: Paise;
  otherAdjustments: Paise;
  tds: Paise;
  tcs: Paise;
  netPayout: Paise;
  ref: SourceRef;
}

export interface SettlementCycle {
  id: string;
  platform: Platform;
  outletId: OutletId;
  cycleId: string;
  start: ISODate;
  end: ISODate;
  expectedPayoutDate: ISODate;
  utr: string | null;
  orderCount: number;
  gross: Paise;
  commission: Paise;
  commissionGst: Paise;
  tds: Paise;
  tcs: Paise;
  otherDeductions: Paise;
  netPayout: Paise;
  orderIds: string[];
}

export interface BankTxn {
  id: string;
  source: "bank";
  date: ISODate;
  valueDate: ISODate | null;
  narration: string;
  refNo: string | null;
  utr: string | null;
  withdrawal: Paise;
  deposit: Paise;
  balance: Paise | null;
  platform: Platform | null;
  outletId: OutletId | null;
  ref: SourceRef;
}

export interface GstInvoice {
  id: string;
  source: "gstr2b" | "tally";
  supplierGstin: string;
  supplierName: string;
  invoiceNo: string;
  invoiceNoNorm: string;
  invoiceDate: ISODate;
  taxable: Paise;
  igst: Paise;
  cgst: Paise;
  sgst: Paise;
  cess: Paise;
  total: Paise;
  itcAvailable: boolean;
  period: string;
  outletId: OutletId | null;
  ledgerEntryIds?: string[];
  ref: SourceRef;
}

export type RecordStatus = "matched" | "mismatched" | "unmatched";

export interface FieldDiff {
  field: string;
  left: string | number | null;
  right: string | number | null;
  deltaPaise?: Paise;
  withinTolerance: boolean;
}

export interface MatchResult {
  id: string;
  recon: ReconId;
  outletId: OutletKey;
  status: RecordStatus;
  method: "exact" | "normalised" | "fuzzy" | "amount_date" | "aggregate" | "utr" | "none";
  score: number;
  leftIds: string[];
  rightIds: string[];
  thirdIds: string[];
  diffs: FieldDiff[];
  notes: string[];
}

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type ImpactKind =
  | "recoverable"
  | "itc_at_risk"
  | "cash_at_risk"
  | "books_correction"
  | "timing"
  | "none";
export type ExceptionStatus = "open" | "in_review" | "escalated" | "resolved" | "expected";

export type ExceptionType =
  | "VENDOR_DUPLICATE_BILL"
  | "VENDOR_INVOICE_MISSING_IN_BOOKS"
  | "BOOKS_INVOICE_MISSING_IN_VENDOR"
  | "VENDOR_AMOUNT_MISMATCH"
  | "VENDOR_PAYMENT_NOT_ACKNOWLEDGED"
  | "VENDOR_CREDIT_NOT_IN_BOOKS"
  | "AGG_SHORT_PAYMENT"
  | "AGG_EXCESS_PAYMENT"
  | "AGG_EXCESS_COMMISSION"
  | "AGG_TDS_RATE"
  | "AGG_REFUND_ON_DELIVERED"
  | "AGG_DUPLICATE_ORDER"
  | "AGG_PAYOUT_DELAYED"
  | "AGG_PAYOUT_IN_TRANSIT"
  | "AGG_PAYOUT_MISSING"
  | "AGG_SETTLEMENT_ARITHMETIC"
  | "BOOKS_SETTLEMENT_MISMATCH"
  | "BANK_CREDIT_NOT_IN_BOOKS"
  | "BOOKS_RECEIPT_NOT_IN_BANK"
  | "BOOKS_BANK_AMOUNT_MISMATCH"
  | "BANK_DEBIT_NOT_IN_BOOKS"
  | "BOOKS_PAYMENT_NOT_IN_BANK"
  | "GST_ITC_MISSING_IN_2B"
  | "GST_2B_NOT_IN_BOOKS"
  | "GST_VALUE_MISMATCH"
  | "GST_INVOICE_NO_SUGGESTED"
  | "GST_INVALID_GSTIN";

export interface EvidenceItem {
  label: string;
  value: string;
  recordId?: string;
  source?: SourceKind;
}

export interface RecommendedAction {
  summary: string;
  steps: string[];
  owner: "founder" | "analyst" | "accountant";
  draftMessage?: string;
  dueHint?: string;
}

export interface Exception {
  id: string;
  type: ExceptionType;
  ruleId: string;
  recon: ReconId;
  title: string;
  explanation: string;
  severity: Severity;
  impactKind: ImpactKind;
  amount: Paise;
  outletId: OutletKey;
  primarySource: SourceKind;
  sources: SourceKind[];
  counterparty: string;
  date: ISODate;
  ageDays: number;
  priority: number;
  defaultStatus: "open" | "expected";
  keys: Record<string, string>;
  recordIds: { side: SourceKind; ids: string[] }[];
  matchResultId: string | null;
  relatedExceptionIds: string[];
  evidence: EvidenceItem[];
  recommendedAction: RecommendedAction;
  lowConfidenceSource: boolean;
}

export interface ExceptionState {
  status: ExceptionStatus;
  assignee?: string;
  escalatedTo?: string;
  comments: { id: string; at: string; author: string; text: string }[];
  history: { at: string; from: ExceptionStatus; to: ExceptionStatus; note?: string }[];
}

export type ParsedDataset =
  | { kind: "tally_daybook" | "tally_ledger"; fileId: string; entries: LedgerEntry[] }
  | {
      kind: "swiggy_payout" | "zomato_payout";
      fileId: string;
      platform: Platform;
      outletId: OutletId;
      orders: SettlementRecord[];
    }
  | {
      kind: "bank_statement";
      fileId: string;
      account: { bank: string; accountMasked: string };
      openingBalance: Paise;
      closingBalance: Paise;
      txns: BankTxn[];
      fingerprint: string;
    }
  | { kind: "gstr2b"; fileId: string; gstin: string; period: string; invoices: GstInvoice[] }
  | {
      kind: "vendor_statement";
      fileId: string;
      vendorKey: string;
      vendorName: string;
      vendorGstin: string | null;
      extraction: { mode: ExtractionMode; model?: string; warnings: string[]; reviewed: boolean };
      lines: VendorInvoice[];
    };

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  mime: string;
  sha256: string;
  uploadedAt: string;
  origin: "user" | "sample";
  kind: FileKind | null;
  kindConfidence: number;
  outletId: OutletId | null;
  status: "processing" | "parsed" | "needs_review" | "rejected" | "error";
  rejectCode?: string;
  rejectReason?: string;
  warnings: string[];
  rowCount: number;
  extractionMode?: ExtractionMode;
}

export interface ActivityEvent {
  id: string;
  at: string;
  level: "info" | "warn" | "error";
  category: "upload" | "parse" | "extract" | "reconcile" | "workflow" | "system";
  message: string;
  fileId?: string;
  read: boolean;
}

export interface Rate {
  total: number;
  matched: number;
  mismatched: number;
  unmatched: number;
  matchRate: number;
  valueTotalPaise: Paise;
  valueMatchedPaise: Paise;
}

export interface FounderAction {
  id: string;
  title: string;
  counterparty: string;
  outletId: OutletKey;
  amount: Paise;
  count: number;
  priority: number;
  owner: RecommendedAction["owner"];
  dueHint?: string;
  draftMessage?: string;
  exceptionIds: string[];
  severity: Severity;
}

export interface ReconcileStats {
  bySource: Partial<Record<SourceKind, Rate>>;
  byOutlet: Record<string, Partial<Record<SourceKind, Rate>>>;
  byRecon: Record<ReconId, Rate>;
  excluded: number;
}

export interface ReconcileResult {
  runId: string;
  ranAt: string;
  durationMs: number;
  results: MatchResult[];
  recordStatus: Record<string, { status: RecordStatus; matchResultId: string | null; note?: string }>;
  exceptions: Exception[];
  stats: ReconcileStats;
  founder: {
    cashAtRiskPaise: Paise;
    byImpactKind: Record<string, Paise>;
    countsBySeverity: Record<string, number>;
    inTransitPaise: Paise;
    topActions: FounderAction[];
  };
  cycles: SettlementCycle[];
  warnings: string[];
}
