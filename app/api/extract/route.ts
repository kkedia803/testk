import { createHash } from "node:crypto";
import { fail, fromError, ok, reqId } from "@/lib/api/respond";
import { readUpload } from "@/lib/api/upload";
import { ingestBytes } from "@/lib/parsers";

export const maxDuration = 60;

/** Re-extract a single vendor statement (e.g. retry with AI, or force local). */
export async function POST(req: Request) {
  const id = reqId();
  try {
    const u = await readUpload(req);
    const mode = new URL(req.url).searchParams.get("mode");
    const fileId = u.fileId || createHash("sha256").update(u.bytes).digest("hex").slice(0, 12);
    const r = await ingestBytes({ ...u, fileId, kindOverride: "vendor_statement", forceLocal: u.forceLocal || mode === "local" });
    if (r.dataset.kind !== "vendor_statement") return fail("EXTRACTION_FAILED", "Not a vendor statement.");
    return ok({ file: r.file, dataset: r.dataset });
  } catch (e) {
    return fromError(e, id);
  }
}
