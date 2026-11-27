import { createHash } from "node:crypto";
import { fromError, ok, reqId } from "@/lib/api/respond";
import { readUpload } from "@/lib/api/upload";
import { ingestBytes } from "@/lib/parsers";

export const maxDuration = 60;

export async function POST(req: Request) {
  const id = reqId();
  try {
    const u = await readUpload(req);
    const fileId = u.fileId || createHash("sha256").update(u.bytes).digest("hex").slice(0, 12);
    const r = await ingestBytes({ ...u, fileId });
    return ok({ file: r.file, dataset: r.dataset });
  } catch (e) {
    return fromError(e, id);
  }
}
