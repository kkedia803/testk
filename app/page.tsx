"use client";
import { AlertTriangle, ArrowRight, Check, Clipboard, Clock, Gauge, IndianRupee, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Money, OutletTag, SeverityBadge, SOURCE_LABEL } from "@/components/data/chips";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import { useExceptions } from "@/lib/client/selectors";
import { useStore } from "@/lib/client/store";
import { toast } from "@/lib/client/toast";
import { formatINRCompact, formatPct } from "@/lib/domain/format";
import { summarise } from "@/lib/engine/run";
import type { SourceKind } from "@/lib/domain/types";

const KIND_LABEL: Record<string, string> = { recoverable: "Recoverable from platforms/vendors", itc_at_risk: "GST ITC at risk", cash_at_risk: "Cash at risk", books_correction: "Books to correct", timing: "Timing" };
const KIND_COLOR: Record<string, string> = { recoverable: "#4f46e5", itc_at_risk: "#f59e0b", cash_at_risk: "#e11d48", books_correction: "#0ea5e9", timing: "#94a3b8", none: "#cbd5e1" };

export default function Dashboard() {
  const recon = useStore((s) => s.recon);
  const running = useStore((s) => s.reconRunning);
  const files = useStore((s) => s.files);
  const { live, cashAtRisk, byKind, bySeverity, inTransit } = useExceptions();
  const outlet = useStore((s) => s.outletFilter);

  const actions = useMemo(() => summarise(live).topActions, [live]);
  const chart = useMemo(() => {
    if (!recon) return [];
    return (["tally", "vendor", "swiggy", "zomato", "bank", "gstr2b"] as SourceKind[]).map((s) => ({
      source: SOURCE_LABEL[s],
      Koramangala: Math.round((recon.stats.byOutlet.KOR?.[s]?.matchRate ?? NaN) * 1000) / 10,
      Indiranagar: Math.round((recon.stats.byOutlet.IND?.[s]?.matchRate ?? NaN) * 1000) / 10,
      Company: Math.round((recon.stats.byOutlet.COMPANY?.[s]?.matchRate ?? NaN) * 1000) / 10,
    }));
  }, [recon]);
  const donut = Object.entries(byKind).filter(([, v]) => v > 0).map(([k, v]) => ({ name: KIND_LABEL[k] ?? k, key: k, value: Math.round(v / 100) }));

  if (running && !recon) return <div className="space-y-4"><Skeleton className="h-10 w-80" /><div className="grid gap-4 md:grid-cols-4"><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div><Skeleton className="h-80" /></div>;

  if (!recon) {
    return (
      <>
        <PageHeader title="Founder dashboard" subtitle="See every mismatch between your books, vendors, Swiggy/Zomato payouts, bank and GST, and what to do about it." />
        <EmptyState icon={<UploadCloud className="h-6 w-6" />} title={files.length ? "Run the reconciliation to see results" : "No data yet"}
          body={files.length ? "Your files are loaded. Run the reconciliation from the top bar." : "Load the bundled October 2026 sample (two restaurants, Swiggy + Zomato, 8 vendors) or upload your own Tally, payout, bank and GST files."}
          action={<><LoadSampleButton size="lg" /><Link href="/upload"><Button variant="outline" size="lg"><UploadCloud className="h-4 w-4" />Upload files</Button></Link></>} />
      </>
    );
  }

  const totalMatched = Object.values(recon.stats.bySource).reduce((a, r) => a + (r?.matched ?? 0), 0);
  const totalAll = Object.values(recon.stats.bySource).reduce((a, r) => a + (r?.total ?? 0), 0);
  const openCount = live.filter((e) => e.defaultStatus === "open").length;

  return (
    <>
      <PageHeader title="Founder dashboard" subtitle={`October 2026 · ${outlet === "ALL" ? "all outlets" : outlet === "COMPANY" ? "company-level items" : outlet === "KOR" ? "Koramangala" : "Indiranagar"} · reconciliation ran in ${recon.durationMs} ms`}
        actions={<Link href="/exceptions"><Button variant="outline">Review exceptions <ArrowRight className="h-4 w-4" /></Button></Link>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5 ring-1 ring-indigo-100">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-500"><IndianRupee className="h-4 w-4 text-indigo-600" />Cash at risk</div>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 tabular">{formatINRCompact(cashAtRisk)}</p>
          <p className="mt-2 text-xs leading-5 text-slate-500">Recoverable {formatINRCompact(byKind.recoverable ?? 0)} · ITC {formatINRCompact(byKind.itc_at_risk ?? 0)} · Cash {formatINRCompact(byKind.cash_at_risk ?? 0)}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-500"><AlertTriangle className="h-4 w-4 text-orange-500" />Open exceptions</div>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular">{openCount}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{(["critical", "high", "medium", "low"] as const).map((s) => (bySeverity[s] ? <span key={s} className="inline-flex items-center gap-1 text-xs text-slate-600"><SeverityBadge s={s} /><b>{bySeverity[s]}</b></span> : null))}</div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-500"><Gauge className="h-4 w-4 text-emerald-600" />Overall match rate</div>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular">{formatPct(totalAll ? totalMatched / totalAll : 0)}</p>
          <p className="mt-2 text-xs text-slate-500">{totalMatched.toLocaleString("en-IN")} of {totalAll.toLocaleString("en-IN")} records matched across all sources</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-500"><Clock className="h-4 w-4 text-slate-500" />Payouts in transit</div>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular">{formatINRCompact(inTransit)}</p>
          <p className="mt-2 text-xs text-slate-500">Week-44 settlements due in early November. Expected, not errors.</p>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="What to do this week" subtitle="Prioritised by rupee impact × severity × age. Each action groups related exceptions." />
        {actions.length === 0 ? <div className="flex items-center gap-2 px-5 py-8 text-sm text-emerald-700"><Check className="h-4 w-4" />Nothing needs your attention.</div> : (
          <ul className="divide-y divide-slate-100">
            {actions.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <SeverityBadge s={a.severity} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{a.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{a.count} item{a.count > 1 ? "s" : ""} · owner: {a.owner}{a.dueHint ? ` · ${a.dueHint}` : ""}{a.outletId !== "COMPANY" && <> · <OutletTag o={a.outletId} /></>}</p>
                </div>
                <Money p={a.amount} className="text-sm font-semibold text-slate-900" />
                <div className="flex gap-2">
                  {a.draftMessage && <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(a.draftMessage!); toast("success", "Draft message copied."); }}><Clipboard className="h-3.5 w-3.5" />Copy message</Button>}
                  <Link href={`/exceptions?id=${a.exceptionIds[0]}`}><Button size="sm">View items</Button></Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Match rate by source and outlet" subtitle="Share of records that reconcile cleanly. Week-44 orders are left out until their November bank credits arrive." />
          <div className="h-72 px-2 py-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="source" tick={{ fontSize: 12 }} /><YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v) => (typeof v === "number" ? `${v}%` : v)} /><Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Koramangala" fill="#4f46e5" radius={[4, 4, 0, 0]} /><Bar dataKey="Indiranagar" fill="#10b981" radius={[4, 4, 0, 0]} /><Bar dataKey="Company" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Impact by kind" subtitle="Open exceptions, ₹" />
          <div className="h-72 px-2 py-4">
            {donut.length === 0 ? <p className="p-6 text-sm text-slate-500">No open impact.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart><Pie data={donut} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>{donut.map((d) => <Cell key={d.key} fill={KIND_COLOR[d.key] ?? "#cbd5e1"} />)}</Pie><Tooltip formatter={(v) => (typeof v === "number" ? `₹${v.toLocaleString("en-IN")}` : v)} /><Legend wrapperStyle={{ fontSize: 11 }} /></PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {(["KOR", "IND"] as const).map((o) => {
          const ex = recon.exceptions.filter((e) => e.outletId === o && e.defaultStatus === "open");
          const gross = recon.cycles.filter((c) => c.outletId === o).reduce((a, c) => a + c.gross, 0);
          return (
            <Card key={o} className="p-5">
              <div className="flex items-center justify-between"><OutletTag o={o} /><Link href="/outlets" className="text-xs font-medium text-indigo-600">Compare outlets →</Link></div>
              <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                <div><p className="text-xs text-slate-500">Aggregator sales</p><p className="font-semibold tabular">{formatINRCompact(gross)}</p></div>
                <div><p className="text-xs text-slate-500">Open exceptions</p><p className="font-semibold tabular">{ex.length}</p></div>
                <div><p className="text-xs text-slate-500">Exception value</p><p className="font-semibold tabular">{formatINRCompact(ex.reduce((a, e) => a + e.amount, 0))}</p></div>
              </div>
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-slate-400"><Badge>Tip</Badge> Resolve or escalate items on the Exceptions page and the numbers above update instantly.</p>
    </>
  );
}
