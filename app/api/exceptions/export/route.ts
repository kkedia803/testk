import { fail, fromError, reqId } from "@/lib/api/respond";
import { ExportRequest } from "@/lib/api/schemas";
import { exceptionsToCsv } from "@/lib/exceptions/export";
import type { Exception, ExceptionState } from "@/lib/domain/types";

export async function POST(req: Request) {
  const id = reqId();
  try {
    const parsed = ExportRequest.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("VALIDATION", "Invalid export request.");
    const csv = exceptionsToCsv(parsed.data.exceptions as Exception[], parsed.data.states as Record<string, ExceptionState>);
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="exceptions_oct2026.csv"' } });
  } catch (e) {
    return fromError(e, id);
  }
}
