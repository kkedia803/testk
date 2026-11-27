import { ok } from "@/lib/api/respond";
import { DEFAULT_RULES_CONFIG } from "@/lib/config/rules-config";
import { REGISTRY } from "@/lib/engine/rules/registry";

export function GET() {
  return ok({
    rules: REGISTRY.map((r) => ({ id: r.id, name: r.name, recon: r.recon, severity: r.severity, impactKind: r.impactKind, description: r.description, exceptionTypes: r.exceptionTypes, params: r.params(DEFAULT_RULES_CONFIG), examples: r.examples.map((e) => ({ name: e.name, expectHits: e.expectHits })) })),
  });
}
