import { AS_OF, GSTR3B_DUE, PERIOD, PERIOD_END } from "./entity";
import { CONTRACTS } from "./contracts";

export interface RulesConfig {
  period: string;
  periodEnd: string;
  asOf: string;
  gstr3bDue: string;
  amountTolPaise: number; // Rs 1 rounding tolerance
  rateTolBps: number; // 0.05 percentage points
  settlementArithTolPaise: number; // Rs 0.05 per order
  slaDays: number; // days after expected payout date
  tdsRateBps: number; // 194O; configurable (public guidance conflicts)
  tcsRateBps: number; // Sec 52; 0 where e-commerce operator pays GST u/s 9(5)
  gstOnFeesBps: number;
  contractCommissionBps: { swiggy: number; zomato: number };
  criticalThresholdPaise: number;
  nearMatchPct: number;
  vendorDateWindowDays: number;
}

export const DEFAULT_RULES_CONFIG: RulesConfig = {
  period: PERIOD,
  periodEnd: PERIOD_END,
  asOf: AS_OF,
  gstr3bDue: GSTR3B_DUE,
  amountTolPaise: 100,
  rateTolBps: 5,
  settlementArithTolPaise: 5,
  slaDays: 2,
  tdsRateBps: 10,
  tcsRateBps: 0,
  gstOnFeesBps: 1800,
  contractCommissionBps: { swiggy: CONTRACTS.swiggy.commissionBps, zomato: CONTRACTS.zomato.commissionBps },
  criticalThresholdPaise: 5000000,
  nearMatchPct: 0.1,
  vendorDateWindowDays: 7,
};
