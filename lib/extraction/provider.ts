import type { ExtractionMode } from "../domain/types";
import { ParseError } from "../parsers/errors";
import { extractPdfLocal, lookupPhotoFixture } from "./local";
import type { RawStmtRow } from "./rows";
import { createClaudeClient, extractWithClaude, DEFAULT_MODEL, type AnthropicLike } from "./claude";

export interface ExtractInput { bytes: Buffer; mime: string; fileName: string; sha256: string; forceLocal?: boolean }
export interface ExtractionOutput { mode: ExtractionMode; model?: string; vendorName: string | null; vendorGstin: string | null; rows: RawStmtRow[]; warnings: string[] }

export const aiAvailable = (): boolean => !!process.env.ANTHROPIC_API_KEY;

/**
 * Chooses the extraction route for PDFs and images (Excel is parsed deterministically elsewhere).
 *  key set:   PDF -> Claude (falls back to local-pdf), image -> Claude
 *  no key:    PDF -> local text-layer; image -> pre-recorded demo fixture, else manual entry
 */
export async function extractStatement(input: ExtractInput, deps: { client?: AnthropicLike; aiEnabled?: boolean } = {}): Promise<ExtractionOutput> {
  const isPdf = input.mime === "application/pdf";
  const useAi = !input.forceLocal && (deps.aiEnabled ?? aiAvailable());
  const warnings: string[] = [];
  if (useAi) {
    try {
      const client = deps.client ?? (await createClaudeClient());
      const r = await extractWithClaude(client, { bytes: input.bytes, mime: input.mime });
      return { mode: "ai", model: r.model, vendorName: r.vendorName, vendorGstin: r.vendorGstin, rows: r.rows, warnings };
    } catch (e) {
      warnings.push(`AI extraction failed (${e instanceof Error ? e.message : "unknown error"}); fell back to local extraction.`);
    }
  }
  if (isPdf) {
    const r = await extractPdfLocal(new Uint8Array(input.bytes));
    return { mode: "local-pdf", vendorName: r.vendorName, vendorGstin: r.vendorGstin, rows: r.rows, warnings: [...warnings, ...r.warnings] };
  }
  const fx = lookupPhotoFixture(input.sha256);
  if (fx) {
    return { mode: "demo-fixture", vendorName: fx.vendorName, vendorGstin: fx.vendorGstin, rows: fx.rows, warnings: [...warnings, "Demo extraction: a pre-recorded result for the bundled sample photo, not live OCR. Review the low-confidence rows."] };
  }
  warnings.push("Photo extraction needs AI mode. Set ANTHROPIC_API_KEY or enter the rows manually.");
  return { mode: "manual", vendorName: null, vendorGstin: null, rows: [], warnings };
}

export { DEFAULT_MODEL };
export { ParseError };
