import { ok } from "@/lib/api/respond";
import { AS_OF, COMPANY, OUTLETS, PERIOD, PLATFORMS, VENDORS } from "@/lib/config/entity";
import { CONTRACTS } from "@/lib/config/contracts";
import { DEFAULT_RULES_CONFIG } from "@/lib/config/rules-config";
import { TAX_NOTES } from "@/lib/config/tax";
import { aiAvailable, DEFAULT_MODEL } from "@/lib/extraction/provider";
import { MAX_UPLOAD_BYTES } from "@/lib/parsers";

export function GET() {
  return ok({
    aiAvailable: aiAvailable(), model: process.env.ANTHROPIC_MODEL ?? DEFAULT_MODEL, period: PERIOD, asOf: AS_OF,
    entity: { name: COMPANY.name, city: COMPANY.city, gstin: COMPANY.gstin, bank: COMPANY.bank },
    outlets: OUTLETS, platforms: Object.values(PLATFORMS).map((p) => ({ id: p.id, name: p.name, legalName: p.legalName })), vendors: VENDORS.map((v) => ({ key: v.key, name: v.name, gstRateBps: v.gstRateBps })),
    contracts: CONTRACTS, tax: TAX_NOTES, rulesConfig: DEFAULT_RULES_CONFIG, limits: { maxUploadBytes: MAX_UPLOAD_BYTES },
  });
}
