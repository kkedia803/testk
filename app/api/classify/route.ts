import { fromError, ok, reqId } from "@/lib/api/respond";
import { readUpload } from "@/lib/api/upload";
import { classifyBytes } from "@/lib/parsers";

export async function POST(req: Request) {
  const id = reqId();
  try {
    const u = await readUpload(req);
    const c = await classifyBytes(u.bytes, u.name);
    return ok({ kind: c.kind, confidence: c.confidence, outletId: c.outletId, reasons: c.reasons });
  } catch (e) {
    return fromError(e, id);
  }
}
