import { fail, fromError, ok, reqId } from "@/lib/api/respond";
import { ActionRequest } from "@/lib/api/schemas";
import { applyAction } from "@/lib/exceptions/workflow";
import type { ExceptionState } from "@/lib/domain/types";

export async function POST(req: Request) {
  const id = reqId();
  try {
    const parsed = ActionRequest.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("VALIDATION", "Invalid exception action.", undefined, parsed.error.issues.slice(0, 5));
    try {
      const state = applyAction(parsed.data.currentState as unknown as ExceptionState, parsed.data.action, parsed.data.actor);
      return ok({ state });
    } catch (e) {
      return fail("VALIDATION", e instanceof Error ? e.message : "Invalid action.");
    }
  } catch (e) {
    return fromError(e, id);
  }
}
