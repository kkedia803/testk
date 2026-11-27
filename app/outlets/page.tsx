"use client";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Money, OutletTag, SOURCE_LABEL } from "@/components/data/chips";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import { statusOf } from "@/lib/client/selectors";
import { useStore } from "@/lib/client/store";
import { CONTRACTS } from "@/lib/config/contracts";
import { formatBps, formatPct } from "@/lib/domain/format";
import type { OutletId, SourceKind } from "@/lib/domain/types";

export default function OutletsPage() {
  const recon = useStore((s) => s.recon);
  const states = useStore((s) => s.exceptionStates);
  if (!recon) return (<><PageHeader title="Outlets" subtitle="Compare Koramangala and Indiranagar." /><EmptyState title="No reconciliation yet" action={<LoadSampleButton />} /></>);
  const outlets: OutletId[] = ["KOR", "IND"];
  const data = outlets.map((o) => {
    const cy = recon.cycles.filter((c) => c.outletId === o);
    const gross = cy.reduce((a, c) => a + c.gross, 0);
    const comm = cy.reduce((a, c) => a + c.commission, 0);
    const net = cy.reduce((a, c) => a + c.netPayout, 0);
    const swG = cy.filter((c) => c.platform === "swiggy").reduce((a, c) => a + c.gross, 0);
    const swC = cy.filter((c) => c.platform === "swiggy").reduce((a, c) => a + c.commission, 0);
    const zoG = cy.filter((c) => c.platform === "zomato").reduce((a, c) => a + c.gross, 0);
    const zoC = cy.filter((c) => c.platform === "zomato").reduce((a, c) => a + c.commission, 0);
    const ex = recon.exceptions.filter((e) => e.outletId === o && e.defaultStatus === "open");
    const live = ex.filter((e) => ["open", "in_review", "escalated"].includes(statusOf(e, states)));
    return { o, gross, comm, net, effSwiggy: swG ? swC / swG : 0, effZomato: zoG ? zoC / zoG : 0, deductions: gross ? (gross - net) / gross : 0, realisation: gross ? net / gross : 0,
      delays: recon.exceptions.filter((e) => e.outletId === o && e.type === "AGG_PAYOUT_DELAYED").length, exCount: live.length, exValue: live.reduce((a, e) => a + e.amount, 0), stats: recon.stats.byOutlet[o] ?? {} };
  });
  const chart = [
    { metric: "Deductions % of sales", Koramangala: +(data[0].deductions * 100).toFixed(1), Indiranagar: +(data[1].deductions * 100).toFixed(1) },
    { metric: "Net realisation %", Koramangala: +(data[0].realisation * 100).toFixed(1), Indiranagar: +(data[1].realisation * 100).toFixed(1) },
    { metric: "Swiggy commission %", Koramangala: +(data[0].effSwiggy * 100).toFixed(2), Indiranagar: +(data[1].effSwiggy * 100).toFixed(2) },
    { metric: "Zomato commission %", Koramangala: +(data[0].effZomato * 100).toFixed(2), Indiranagar: +(data[1].effZomato * 100).toFixed(2) },
  ];
  const company = recon.exceptions.filter((e) => e.outletId === "COMPANY" && e.defaultStatus === "open");
  return (
    <>
      <PageHeader title="Outlet comparison" subtitle="Where the money leaks differs by outlet: effective commission against contract, deductions, delays and exceptions." />
      <div className="grid gap-4 md:grid-cols-2">
        {data.map((d) => (
          <Card key={d.o} className="p-5">
            <div className="flex items-center justify-between"><OutletTag o={d.o} /><span className="text-xs text-slate-500">Aggregator sales <Money p={d.gross} className="font-semibold text-slate-900" /></span></div>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div><dt className="text-xs text-slate-500">Effective Swiggy commission</dt><dd className={`font-semibold tabular ${d.effSwiggy * 10000 > CONTRACTS.swiggy.commissionBps + 5 ? "text-rose-700" : ""}`}>{formatPct(d.effSwiggy, 2)} <span className="text-xs font-normal text-slate-400">vs {formatBps(CONTRACTS.swiggy.commissionBps)} contract</span></dd></div>
              <div><dt className="text-xs text-slate-500">Effective Zomato commission</dt><dd className="font-semibold tabular">{formatPct(d.effZomato, 2)} <span className="text-xs font-normal text-slate-400">vs {formatBps(CONTRACTS.zomato.commissionBps)} contract</span></dd></div>
              <div><dt className="text-xs text-slate-500">Total deductions</dt><dd className="font-semibold tabular">{formatPct(d.deductions)} of sales</dd></div>
              <div><dt className="text-xs text-slate-500">Net realisation</dt><dd className="font-semibold tabular">{formatPct(d.realisation)}</dd></div>
              <div><dt className="text-xs text-slate-500">Late payouts</dt><dd className="font-semibold tabular">{d.delays}</dd></div>
              <div><dt className="text-xs text-slate-500">Open exceptions</dt><dd className="font-semibold tabular">{d.exCount} · <Money p={d.exValue} /></dd></div>
            </dl>
            <div className="mt-4 border-t border-slate-100 pt-3"><p className="mb-2 text-xs text-slate-500">Match rate by source</p>
              <div className="flex flex-wrap gap-2">{(Object.keys(d.stats) as SourceKind[]).map((s) => <span key={s} className="rounded-md bg-slate-50 px-2 py-1 text-xs"><span className="text-slate-500">{SOURCE_LABEL[s]}</span> <b className="tabular">{formatPct(d.stats[s]!.matchRate, 0)}</b></span>)}</div></div>
          </Card>
        ))}
      </div>
      <Card className="mt-6"><CardHeader title="Side by side" /><div className="h-72 px-2 py-4"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} /><XAxis dataKey="metric" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} unit="%" /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} /><Bar dataKey="Koramangala" fill="#4f46e5" radius={[4, 4, 0, 0]} /><Bar dataKey="Indiranagar" fill="#10b981" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Card>
      <Card className="mt-6 p-5"><div className="flex items-center justify-between"><div><p className="font-semibold">Company-level (not attributable to one outlet)</p><p className="text-sm text-slate-500">GST-only items, vendor payments without a cost centre and similar.</p></div><span className="text-sm"><b>{company.length}</b> items · <Money p={company.reduce((a, e) => a + e.amount, 0)} /></span></div></Card>
    </>
  );
}
