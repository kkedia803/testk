import { z } from "zod";
import { VendorStatementSchema, type VendorStatementExtraction } from "./schema";
import type { RawStmtRow } from "./rows";

export class ExtractionFailed extends Error {}

export interface AnthropicLike {
  messages: { create(args: Record<string, unknown>): Promise<{ stop_reason?: string | null; content: Array<{ type: string; input?: unknown; text?: string }> }> };
}

export const DEFAULT_MODEL = "claude-sonnet-5-5";

const PROMPT = `You are extracting an Indian vendor's statement of account for a restaurant business.
Extract EVERY statement line (opening balance, tax invoices, payments received, credit notes) using the record_statement tool.
Rules: dates as YYYY-MM-DD; all amounts in rupees as plain numbers; "debit" = amount the customer owes (invoices/debit notes), "credit" = amounts paid or credited (payments, credit notes);
doc number exactly as printed; give each row a confidence between 0 and 1 (lower it when the print is blurry or you are unsure of a digit); never invent rows or digits.`;

export async function createClaudeClient(): Promise<AnthropicLike> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  return new Anthropic({ timeout: 55_000, maxRetries: 1 }) as unknown as AnthropicLike;
}

export async function extractWithClaude(
  client: AnthropicLike,
  input: { bytes: Buffer; mime: string },
  model: string = process.env.ANTHROPIC_MODEL ?? DEFAULT_MODEL,
): Promise<{ vendorName: string | null; vendorGstin: string | null; rows: RawStmtRow[]; model: string }> {
  const data = input.bytes.toString("base64");
  const isPdf = input.mime === "application/pdf";
  const mediaBlock = isPdf
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
    : { type: "image", source: { type: "base64", media_type: input.mime, data } };
  const res = await client.messages.create({
    model,
    max_tokens: 16000,
    tools: [{ name: "record_statement", description: "Record the extracted vendor statement", input_schema: z.toJSONSchema(VendorStatementSchema) }],
    tool_choice: { type: "tool", name: "record_statement" },
    messages: [{ role: "user", content: [mediaBlock, { type: "text", text: PROMPT }] }],
  });
  if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") throw new ExtractionFailed(`Model stopped with ${res.stop_reason}`);
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block) throw new ExtractionFailed("Model returned no structured output");
  const parsed = VendorStatementSchema.safeParse(block.input);
  if (!parsed.success) throw new ExtractionFailed("Model output failed validation");
  return { ...toRaw(parsed.data), model };
}

function toRaw(p: VendorStatementExtraction) {
  return {
    vendorName: p.vendorName,
    vendorGstin: p.vendorGstin,
    rows: p.rows.map<RawStmtRow>((r, i) => ({
      date: r.date, docNo: r.docNo, description: r.description, docType: r.docType, debit: Math.round(r.debit * 100), credit: Math.round(r.credit * 100),
      balance: r.balance === null ? null : Math.round(r.balance * 100), shipTo: null, confidence: r.confidence, where: { row: i + 1 },
    })),
  };
}
