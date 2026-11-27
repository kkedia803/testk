import type { Platform } from "../domain/types";

export interface ContractTerms {
  commissionBps: number;
  gstOnFeesBps: number;
  pgBps: number; // payment collection / gateway charge, % of customer payable
  platformFeePaise: number; // per delivered order
  adSpendPerCyclePaise: Record<string, number>; // outlet -> weekly ad spend
}

export const CONTRACTS: Record<Platform, ContractTerms> = {
  swiggy: { commissionBps: 2200, gstOnFeesBps: 1800, pgBps: 180, platformFeePaise: 0, adSpendPerCyclePaise: { KOR: 150000, IND: 0 } },
  zomato: { commissionBps: 2000, gstOnFeesBps: 1800, pgBps: 190, platformFeePaise: 300, adSpendPerCyclePaise: { KOR: 0, IND: 0 } },
};
