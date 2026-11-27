import { fail, fromError, ok, reqId } from "@/lib/api/respond";
import { ReconcileRequest } from "@/lib/api/schemas";
import { runReconciliation } from "@/lib/engine/run";
import type { ParsedDataset } from "@/lib/domain/types";

export const maxDuration = 30;

export async function POST(req: Request) {
  const id = reqId();
  try {
    const body = await req.json().catch(() => null);
    const parsed = ReconcileRequest.safeParse(body);
    if (!parsed.success) return fail("VALIDATION", "The reconciliation request is malformed.", undefined, parsed.error.issues.slice(0, 5));
    const result = runReconciliation(parsed.data.datasets as unknown as ParsedDataset[], parsed.data.config ?? {});
    return ok(result);
  } catch (e) {
    return fromError(e, id);
  }
}
