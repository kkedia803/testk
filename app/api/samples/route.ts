import { ok } from "@/lib/api/respond";
import manifest from "@/lib/config/manifest.json";

export function GET() {
  return ok(manifest);
}
