import { ParseError } from "../parsers/errors";
import type { FileKind, OutletId } from "../domain/types";

const KINDS: FileKind[] = ["tally_daybook", "tally_ledger", "swiggy_payout", "zomato_payout", "bank_statement", "gstr2b", "vendor_statement"];

export async function readUpload(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ParseError("VALIDATION", "Expected a multipart form upload with a 'file' field.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new ParseError("VALIDATION", "No file was attached.");
  const kind = form.get("kindOverride");
  const outlet = form.get("outletOverride");
  return {
    bytes: Buffer.from(await file.arrayBuffer()),
    name: file.name || "upload",
    fileId: String(form.get("fileId") || ""),
    kindOverride: typeof kind === "string" && (KINDS as string[]).includes(kind) ? (kind as FileKind) : null,
    outletOverride: outlet === "KOR" || outlet === "IND" ? (outlet as OutletId) : null,
    forceLocal: form.get("forceLocal") === "true",
  };
}
