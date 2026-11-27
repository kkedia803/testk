import { z } from "zod";

export const DatasetKinds = ["tally_daybook", "tally_ledger", "swiggy_payout", "zomato_payout", "bank_statement", "gstr2b", "vendor_statement"] as const;

export const ReconcileRequest = z.object({
  period: z.string().optional(),
  datasets: z.array(z.object({ kind: z.enum(DatasetKinds), fileId: z.string() }).loose()).max(100),
  config: z.object({
    amountTolPaise: z.number().int().min(0).max(100000).optional(), rateTolBps: z.number().min(0).max(1000).optional(), slaDays: z.number().min(0).max(30).optional(),
    tdsRateBps: z.number().min(0).max(1000).optional(), tcsRateBps: z.number().min(0).max(1000).optional(),
  }).optional(),
});

export const ActionRequest = z.object({
  currentState: z.object({
    status: z.enum(["open", "in_review", "escalated", "resolved", "expected"]),
    assignee: z.string().optional(), escalatedTo: z.string().optional(),
    comments: z.array(z.object({ id: z.string(), at: z.string(), author: z.string(), text: z.string() })),
    history: z.array(z.object({ at: z.string(), from: z.string(), to: z.string(), note: z.string().optional() })),
  }),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("status"), to: z.enum(["open", "in_review", "escalated", "resolved", "expected"]), note: z.string().optional() }),
    z.object({ type: z.literal("comment"), text: z.string().max(2000) }),
    z.object({ type: z.literal("escalate"), to: z.string().max(100), note: z.string().max(500).optional() }),
    z.object({ type: z.literal("assign"), to: z.string().max(100) }),
  ]),
  actor: z.string().min(1).max(80),
});

export const ExportRequest = z.object({ exceptions: z.array(z.any()).max(5000), states: z.record(z.string(), z.any()).default({}) });
