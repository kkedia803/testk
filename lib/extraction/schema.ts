import { z } from "zod";

export const ExtractedRowSchema = z.object({
  date: z.string().describe("YYYY-MM-DD"),
  docType: z.enum(["invoice", "payment", "credit_note", "debit_note", "opening", "other"]),
  docNo: z.string().nullable(),
  description: z.string(),
  debit: z.number().describe("Amount in rupees the customer owes (invoice/debit note); 0 if none"),
  credit: z.number().describe("Amount in rupees paid / credited (payment, credit note); 0 if none"),
  balance: z.number().nullable(),
  confidence: z.number().min(0).max(1),
});

export const VendorStatementSchema = z.object({
  vendorName: z.string().nullable(),
  vendorGstin: z.string().nullable(),
  rows: z.array(ExtractedRowSchema),
});

export type VendorStatementExtraction = z.infer<typeof VendorStatementSchema>;
