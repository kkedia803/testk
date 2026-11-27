import { createHash } from "node:crypto";
import { finalizeVendorStatement } from "../extraction/rows";
import { extractStatement, type ExtractInput } from "../extraction/provider";
import { extractPdfTextForClassify } from "./pdf-text";
import type { ExtractionMode, FileKind, OutletId, ParsedDataset, UploadedFile } from "../domain/types";
import { parseSwiggy, parseZomato } from "./aggregators";
import { parseBank } from "./bank";
import { classifyLoaded, loadContainer, sniffContainer, type Classification } from "./classify";
import { ParseError } from "./errors";
import { parseGstr2b } from "./gstr2b";
import { parseTallyDaybook, parseTallyLedger } from "./tally";
import { parseVendorExcel } from "./vendor-excel";

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export interface IngestInput {
  bytes: Buffer;
  name: string;
  fileId: string;
  kindOverride?: FileKind | null;
  outletOverride?: OutletId | null;
  forceLocal?: boolean;
}

export interface IngestResult {
  file: Pick<UploadedFile, "id" | "name" | "size" | "mime" | "sha256" | "kind" | "kindConfidence" | "outletId" | "status" | "warnings" | "rowCount" | "extractionMode">;
  dataset: ParsedDataset;
  classification: Classification;
}

export async function classifyBytes(bytes: Buffer, name: string): Promise<Classification> {
  const c = sniffContainer(bytes, name);
  const loaded = loadContainer(bytes, c);
  const pdfText = c.container === "pdf" ? await extractPdfTextForClassify(bytes) : undefined;
  return classifyLoaded(loaded, pdfText);
}

export async function ingestBytes(input: IngestInput): Promise<IngestResult> {
  if (input.bytes.length > MAX_UPLOAD_BYTES) throw new ParseError("FILE_TOO_LARGE", "Max 4 MB per file (hosting limit). Split the file or export a single month.");
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const c = sniffContainer(input.bytes, input.name);
  const loaded = loadContainer(input.bytes, c);
  const pdfText = c.container === "pdf" ? await extractPdfTextForClassify(input.bytes) : undefined;
  const cls = classifyLoaded(loaded, pdfText);
  const kind = input.kindOverride ?? cls.kind;
  if (!kind || (!input.kindOverride && cls.confidence < 0.5)) {
    throw new ParseError("UNRECOGNISED", `We couldn't tell what this file is${cls.kind ? ` (best guess: ${cls.kind.replace(/_/g, " ")})` : ""}.`, "Pick the file type manually and retry.");
  }
  const outlet = input.outletOverride ?? cls.outletId;
  const ctx = { fileId: input.fileId, fileName: input.name };
  let dataset: ParsedDataset;
  let warnings: string[] = [];
  let mode: ExtractionMode | undefined;
  const firstSheet = loaded.sheets?.[0];
  const rowsOf = () => (loaded.sheets ? loaded.sheets[0].rows : loaded.csv ?? []);
  const sheetName = firstSheet?.name ?? "CSV";

  switch (kind) {
    case "tally_daybook": ({ dataset, warnings } = parseTallyDaybook(rowsOf(), { ...ctx, sheet: sheetName })); break;
    case "tally_ledger": ({ dataset, warnings } = parseTallyLedger(rowsOf(), { ...ctx, sheet: sheetName })); break;
    case "swiggy_payout": {
      if (!loaded.sheets) throw new ParseError("PARSE_FAILED", "Swiggy payout reports are expected as Excel with an 'Order Level' sheet.");
      ({ dataset, warnings } = parseSwiggy(loaded.sheets, ctx, outlet)); break;
    }
    case "zomato_payout": ({ dataset, warnings } = parseZomato(rowsOf(), { ...ctx, sheet: sheetName }, outlet)); break;
    case "bank_statement": ({ dataset, warnings } = parseBank(rowsOf(), { ...ctx, sheet: sheetName })); break;
    case "gstr2b": {
      if (!loaded.sheets) throw new ParseError("PARSE_FAILED", "GSTR-2B is expected as the Excel file downloaded from the GST portal.");
      ({ dataset, warnings } = parseGstr2b(loaded.sheets, ctx)); break;
    }
    case "vendor_statement": {
      if (c.container === "xlsx" || c.container === "csv") {
        ({ dataset, warnings } = parseVendorExcel(loaded.sheets ?? [{ name: "CSV", rows: loaded.csv ?? [] }], ctx));
        mode = "local-excel";
      } else {
        const ex: ExtractInput = { bytes: input.bytes, mime: c.mime, fileName: input.name, sha256, forceLocal: input.forceLocal };
        const out = await extractStatement(ex);
        mode = out.mode;
        warnings = out.warnings;
        dataset = finalizeVendorStatement(out.rows, {
          fileId: input.fileId, fileName: input.name, vendorName: out.vendorName ?? input.name.replace(/\.[^.]+$/, ""), vendorGstin: out.vendorGstin,
          mode: out.mode, model: out.model, warnings: out.warnings, baseConfidence: out.mode === "ai" ? 0.85 : 0.9,
        });
      }
      break;
    }
    default: throw new ParseError("UNRECOGNISED", "Unknown file type.");
  }
  const rowCount = datasetRowCount(dataset);
  const needsReview = dataset.kind === "vendor_statement" && (dataset.extraction.mode === "manual" || dataset.lines.some((l) => l.confidence < 0.6));
  return {
    file: {
      id: input.fileId, name: input.name, size: input.bytes.length, mime: c.mime, sha256, kind, kindConfidence: cls.confidence, outletId: dataset.kind === "swiggy_payout" || dataset.kind === "zomato_payout" ? dataset.outletId : null,
      status: needsReview ? "needs_review" : "parsed", warnings, rowCount, extractionMode: mode,
    },
    dataset, classification: cls,
  };
}

export function datasetRowCount(d: ParsedDataset): number {
  switch (d.kind) {
    case "tally_daybook": case "tally_ledger": return d.entries.length;
    case "swiggy_payout": case "zomato_payout": return d.orders.length;
    case "bank_statement": return d.txns.length;
    case "gstr2b": return d.invoices.length;
    case "vendor_statement": return d.lines.length;
  }
}
