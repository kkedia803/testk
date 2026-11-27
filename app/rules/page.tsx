"use client";
import { CheckCircle2, Play, XCircle } from "lucide-react";
import { useState } from "react";
import { SeverityBadge } from "@/components/data/chips";
import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { DEFAULT_RULES_CONFIG } from "@/lib/config/rules-config";
import { TAX_NOTES } from "@/lib/config/tax";
import { formatBps, formatINR } from "@/lib/domain/format";
import { REGISTRY } from "@/lib/engine/rules/registry";

export default function RulesPage() {
  const [res, setRes] = useState<Record<string, boolean>>({});
  const run = () => {
    const out: Record<string, boolean> = {};
    for (const r of REGISTRY) r.examples.forEach((ex, i) => { try { out[`${r.id}:${i}`] = r.check(ex.build()).length === ex.expectHits; } catch { out[`${r.id}:${i}`] = false; } });
    setRes(out);
  };
  const total = REGISTRY.reduce((a, r) => a + r.examples.length, 0);
  const passed = Object.values(res).filter(Boolean).length;
  const c = DEFAULT_RULES_CONFIG;
  return (
    <>
      <PageHeader title="Finance rules" subtitle="The checks the engine applies, how they are configured and the test cases that cover them. The same examples run in Vitest (tests/rules.test.ts)."
        actions={<><Button onClick={run}><Play className="h-4 w-4" />Run all examples</Button>{Object.keys(res).length > 0 && <Badge tone={passed === total ? "emerald" : "rose"}>{passed}/{total} passing</Badge>}</>} />
      <Card className="mb-6 p-5">
        <h3 className="text-sm font-semibold">Configuration</h3>
        <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[["Period", "October 2026"], ["Reporting date (ageing)", c.asOf], ["Rounding tolerance", formatINR(c.amountTolPaise)], ["Commission rate tolerance", `${c.rateTolBps / 100} percentage points`], ["Payout SLA", `${c.slaDays} days after expected date`],
            ["Swiggy contract commission", formatBps(c.contractCommissionBps.swiggy)], ["Zomato contract commission", formatBps(c.contractCommissionBps.zomato)], ["GST on fees", formatBps(c.gstOnFeesBps)], ["TDS u/s 194O", formatBps(c.tdsRateBps)], ["TCS u/s 52", formatBps(c.tcsRateBps)],
            ["Critical threshold", formatINR(c.criticalThresholdPaise)], ["GSTR-3B due", c.gstr3bDue]].map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-slate-100 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="font-medium tabular">{v}</dd></div>)}
        </dl>
        <div className="mt-4 space-y-1.5 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900"><p><b>TDS u/s 194O.</b> {TAX_NOTES.tdsRate194O}</p><p><b>TCS u/s 52.</b> {TAX_NOTES.tcsSec52}</p><p><b>GST u/s 9(5).</b> {TAX_NOTES.gst95}</p><p><b>GST on fees.</b> {TAX_NOTES.gstOnFees}</p><p className="opacity-80">Public guidance is conflicting on several of these rates. Confirm them with your CA before relying on the output.</p></div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {REGISTRY.map((r) => (
          <Card key={r.id} className="p-5">
            <div className="flex flex-wrap items-center gap-2"><Badge tone="indigo">{r.id}</Badge><SeverityBadge s={r.severity} /><Badge>{r.recon}</Badge></div>
            <h3 className="mt-2 font-semibold">{r.name}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">{r.description}</p>
            {Object.keys(r.params(c)).length > 0 && <p className="mt-2 text-xs text-slate-500">{Object.entries(r.params(c)).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>}
            <ul className="mt-3 space-y-1">{r.examples.map((ex, i) => { const st = res[`${r.id}:${i}`]; return (<li key={i} className="flex items-center gap-2 text-xs text-slate-600">{st === undefined ? <span className="h-4 w-4 rounded-full border border-slate-300" /> : st ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-rose-600" />}<span>{ex.name}</span><span className="text-slate-400">→ {ex.expectHits} hit{ex.expectHits === 1 ? "" : "s"}</span></li>); })}</ul>
          </Card>
        ))}
      </div>
    </>
  );
}
