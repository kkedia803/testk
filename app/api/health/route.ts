import { ok } from "@/lib/api/respond";

export function GET() {
  return ok({ status: "ok", version: "0.1.0" });
}
