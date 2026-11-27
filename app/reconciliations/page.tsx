"use client";
import { Suspense, useMemo, useState } from "react";
import { DataTable, type Col } from "@/components/data/DataTable";
import { Money, OutletTag, RecordStatusChip } from "@/components/data/chips";
import { Badge, Card, CardHeader, EmptyState, Input, PageHeader, Select, Tabs } from "@/components/ui";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import { buildRecordIndex, type RecordView } from "@/lib/client/records";
import { useStore } from "@/lib/client/store";
import { useParam } from "@/lib/client/useParam";
import { fmtDateShort } from "@/lib/domain/dates";
import { formatBps, formatINR, formatPct } from "@/lib/domain/format";
import { VENDORS } from "@/lib/config/entity";
import type { MatchResult, ReconId, SettlementCycle, SettlementRecord } from "@/lib/domain/types";

type Tab = "vendor" | "aggregator" | "gst";

function Summary({ results, rate }: { results: MatchResult[]; rate?: number }) {
  const c = { matched: 0, mismatched: 0, unmatched: 0 };
  results.forEach((r) => c[r.status]++);
  const outlets = ["KOR", "IND", "COMPANY"].map((o) => ({ o, n: results.filter((r) => r.outletId === o).length, bad: results.filter((r) => r.outletId === o && r.status !== "matched").length })).filter((x) => x.n);
  return (
    <div className="grid gap-4 md:grid-cols-4">
      <Card className="p-4"><p className="text-xs text-slate-500">Match rate</p><p className="mt-1 text-2xl font-semibold tabular">{formatPct(rate ?? 0)}</p></Card>
      <Card className="p-4"><p className="text-xs text-slate-500">Matched</p><p className="mt-1 text-2xl font-semibold tabular text-emerald-700">{c.matched}</p></Card>
      <Card className="p-4"><p className="text-xs text-slate-500">Mismatched</p><p className="mt-1 text-2xl font-semibold tabular text-amber-700">{c.mismatched}</p></Card>
      <Card className="p-4"><p className="text-xs text-slate-500">Unmatched</p><p className="mt-1 text-2xl font-semibold tabular text-rose-700">{c.unmatched}</p></Card>
      <Card className="p-4 md:col-span-4"><p className="mb-2 text-xs text-slate-500">By outlet (items needing attention / total)</p><div className="flex flex-wrap gap-4">{outlets.map((x) => <div key={x.o} className="flex items-center gap-2 text-sm"><OutletTag o={x.o} /><b className="tabular">{x.bad}</b><span className="text-slate-400">/ {x.n}</span></div>)}</div></Card>
    </div>
  );
}

const rv = (r?: RecordView) => (r ? (<div><p className="font-medium text-slate-900">{r.title}</p><p className="text-xs text-slate-500">{r.subtitle}{r.amount !== undefined && <> · <Money p={r.amount} /></>}</p></div>) : <span className="text-slate-400">–</span>);

function Inner() {
  const recon = useStore((s) => s.recon);
  const datasets = useStore((s) => s.datasets);
  const outletFilter = useStore((s) => s.outletFilter);
  const [tab, setTab] = useParam("tab", "vendor");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [vendor, setVendor] = useState("");
  const [cycleSel, setCycleSel] = useState<string | null>(null);
  const index = useMemo(() => buildRecordIndex(Object.values(datasets), recon), [datasets, recon]);

  if (!recon) return (<><PageHeader title="Reconciliations" subtitle="Books vs vendors, payouts vs bank and Tally, books vs GST." /><EmptyState title="No reconciliation yet" body="Load the sample data or upload your files." action={<LoadSampleButton />} /></>);
  const t = (["vendor", "aggregator", "gst"].includes(tab) ? tab : "vendor") as Tab;
  const results = recon.results.filter((r) => r.recon === (t as ReconId) && (outletFilter === "ALL" || r.outletId === outletFilter));
  const ql = q.toLowerCase();

  const vendorRows = results.map((r) => ({ r, left: index.get(r.leftIds[0]), right: index.get(r.rightIds[0]) })).filter(({ r, left, right }) => {
    if (status && r.status !== status) return false;
    const name = left?.subtitle ?? right?.subtitle ?? "";
    if (vendor && name !== vendor) return false;
    return !ql || `${left?.title} ${right?.title} ${name} ${r.notes.join(" ")}`.toLowerCase().includes(ql);
  });
  const vendorNames = Array.from(new Set(results.map((r) => (index.get(r.leftIds[0]) ?? index.get(r.rightIds[0]))?.subtitle).filter(Boolean))) as string[];
  type VR = (typeof vendorRows)[number];
  const vendorCols: Col<VR>[] = [
    { key: "v", header: "Vendor", cell: ({ left, right }) => <span className="font-medium">{(left ?? right)?.subtitle ?? "–"}</span>, sort: ({ left, right }) => (left ?? right)?.subtitle ?? "" },
    { key: "l", header: "Vendor statement", cell: ({ left }) => rv(left) },
    { key: "r", header: "Tally voucher", cell: ({ right, r }) => (right ? rv(right) : r.rightIds.length > 1 ? <span className="text-xs text-rose-700">{r.rightIds.length} duplicate vouchers</span> : <span className="text-slate-400">–</span>) },
    { key: "d", header: "Difference", align: "right", cell: ({ r }) => { const d = r.diffs[0]; return d?.deltaPaise ? <Money p={d.deltaPaise} className={d.withinTolerance ? "text-slate-500" : "font-semibold text-rose-700"} signed /> : <span className="text-slate-400">–</span>; }, sort: ({ r }) => Math.abs(r.diffs[0]?.deltaPaise ?? 0) },
    { key: "m", header: "Method", cell: ({ r }) => <span className="text-xs text-slate-500">{r.method}</span> },
    { key: "n", header: "Notes", cell: ({ r }) => <span className="text-xs text-slate-500">{r.notes[0] ?? ""}</span> },
    { key: "s", header: "Status", cell: ({ r }) => <RecordStatusChip s={r.status} /> },
  ];

  // aggregators
  const aggResults = recon.results.filter((r) => r.recon === "aggregator");
  const cycles = recon.cycles.filter((c) => outletFilter === "ALL" || c.outletId === outletFilter);
  const bankLink = (c: SettlementCycle) => aggResults.find((r) => r.leftIds[0] === c.id && r.rightIds[0]?.startsWith("bank:")) ?? aggResults.find((r) => r.leftIds[0] === c.id && !r.rightIds.length);
  const cycleCols: Col<SettlementCycle>[] = [
    { key: "c", header: "Cycle", cell: (c) => <span className="whitespace-nowrap font-medium">{c.cycleId}</span>, sort: (c) => c.cycleId },
    { key: "o", header: "Outlet", cell: (c) => <OutletTag o={c.outletId} /> },
    { key: "n", header: "Orders", cell: (c) => <span className="tabular">{c.orderCount}</span>, align: "right", sort: (c) => c.orderCount },
    { key: "g", header: "Gross sales", cell: (c) => <Money p={c.gross} />, align: "right", sort: (c) => c.gross },
    { key: "cm", header: "Commission", cell: (c) => <Money p={c.commission} />, align: "right" },
    { key: "t", header: "TDS", cell: (c) => <Money p={c.tds} />, align: "right" },
    { key: "net", header: "Net (report)", cell: (c) => <Money p={c.netPayout} className="font-medium" />, align: "right", sort: (c) => c.netPayout },
    { key: "b", header: "Bank credit", align: "right", cell: (c) => { const l = bankLink(c); const b = l?.rightIds[0] ? index.get(l.rightIds[0]) : undefined; return b ? <div><Money p={b.amount ?? 0} /><p className="text-[11px] text-slate-400">{b.subtitle}</p></div> : <span className="text-xs text-slate-400">{c.expectedPayoutDate > "2026-10-31" ? `due ${fmtDateShort(c.expectedPayoutDate)}` : "none"}</span>; } },
    { key: "d", header: "Diff", align: "right", cell: (c) => { const d = bankLink(c)?.diffs[0]; return d?.deltaPaise ? <Money p={d.deltaPaise} className={d.withinTolerance ? "text-slate-500" : "font-semibold text-rose-700"} signed /> : <span className="text-slate-400">–</span>; } },
    { key: "s", header: "Status", cell: (c) => { const l = bankLink(c); return l ? <RecordStatusChip s={l.status} /> : <RecordStatusChip s="unmatched" />; } },
  ];
  const orders: SettlementRecord[] = cycleSel ? Object.values(datasets).flatMap((d) => (d.kind === "swiggy_payout" || d.kind === "zomato_payout" ? d.orders.filter((o) => o.cycleId === cycleSel) : [])) : [];
  const orderCols: Col<SettlementRecord>[] = [
    { key: "id", header: "Order", cell: (o) => <span className="font-mono text-xs">{o.orderId}</span> }, { key: "d", header: "Date", cell: (o) => fmtDateShort(o.orderDate), sort: (o) => o.orderDate },
    { key: "st", header: "Order status", cell: (o) => <span className="capitalize">{o.status}</span> },
    { key: "i", header: "Item total", cell: (o) => <Money p={o.itemTotal} />, align: "right" },
    { key: "r", header: "Rate", cell: (o) => formatBps(o.commissionRateBps), align: "right" }, { key: "c", header: "Commission", cell: (o) => <Money p={o.commission} />, align: "right" },
    { key: "rf", header: "Refund", cell: (o) => (o.refundDeduction ? <Money p={o.refundDeduction} className="text-rose-700" /> : "–"), align: "right" },
    { key: "n", header: "Net", cell: (o) => <Money p={o.netPayout} />, align: "right", sort: (o) => o.netPayout },
    { key: "s", header: "Status", cell: (o) => (recon.recordStatus[o.id] ? <RecordStatusChip s={recon.recordStatus[o.id].status} /> : <Badge tone="slate">In transit</Badge>) },
  ];
  const bankRows = aggResults.filter((r) => (r.leftIds[0]?.startsWith("bank:") || r.rightIds[0]?.startsWith("tally:")) && !r.leftIds[0]?.startsWith("cycle:")).map((r) => ({ r, bank: index.get(r.leftIds[0]), entry: index.get(r.rightIds[0]) })).filter(({ r }) => !status || r.status === status).filter(({ bank, entry }) => !ql || `${bank?.title} ${bank?.fields[1]?.[1]} ${entry?.title} ${entry?.subtitle}`.toLowerCase().includes(ql));
  type BR = (typeof bankRows)[number];
  const bankCols: Col<BR>[] = [
    { key: "d", header: "Date", cell: ({ bank, entry }) => (bank ?? entry)?.fields[0]?.[1], sort: ({ bank, entry }) => (bank ?? entry)?.fields[0]?.[1] ?? "" },
    { key: "b", header: "Bank transaction", cell: ({ bank }) => (bank ? (<div className="max-w-xs"><p className="font-medium"><Money p={bank.amount ?? 0} /></p><p className="truncate text-xs text-slate-500" title={bank.fields[1]?.[1]}>{bank.fields[1]?.[1]}</p></div>) : <span className="text-slate-400">–</span>) },
    { key: "t", header: "Tally voucher", cell: ({ entry }) => rv(entry) },
    { key: "df", header: "Difference", align: "right", cell: ({ r }) => { const d = r.diffs[0]; return d?.deltaPaise ? <Money p={d.deltaPaise} className={d.withinTolerance ? "text-slate-500" : "font-semibold text-rose-700"} signed /> : <span className="text-slate-400">–</span>; } },
    { key: "s", header: "Status", cell: ({ r }) => <RecordStatusChip s={r.status} /> },
  ];

  // GST
  const gstRows = results.filter((r) => !status || r.status === status).map((r) => {
    const two = index.get(r.rightIds[0]);
    const get = (f: string) => r.diffs.find((d) => d.field === f);
    const gstin = r.leftIds[0]?.split(":")[2] ?? "";
    const books = VENDORS.find((v) => v.gstin === gstin)?.name ?? two?.subtitle ?? gstin;
    return { r, two, supplier: two?.subtitle ?? books, inv: two?.title ?? r.leftIds[0]?.split(":")[3] ?? "", taxable: get("taxable"), cgst: get("cgst"), sgst: get("sgst"), igst: get("igst") };
  }).filter((x) => !ql || `${x.supplier} ${x.inv}`.toLowerCase().includes(ql));
  type GR = (typeof gstRows)[number];
  const pair = (d?: { left: string | number | null; right: string | number | null; withinTolerance: boolean }) => d ? <span className={d.withinTolerance ? "" : "font-semibold text-rose-700"}>{typeof d.left === "number" ? formatINR(d.left) : d.left} <span className="text-slate-400">|</span> {typeof d.right === "number" ? formatINR(d.right) : d.right}</span> : <span className="text-slate-400">–</span>;
  const gstCols: Col<GR>[] = [
    { key: "s", header: "Supplier", cell: (x) => <span className="font-medium">{x.supplier}</span>, sort: (x) => x.supplier },
    { key: "i", header: "Invoice", cell: (x) => <span className="font-mono text-xs">{x.inv}</span> },
    { key: "tx", header: "Taxable (books | 2B)", cell: (x) => <span className="tabular text-xs">{pair(x.taxable)}</span> },
    { key: "cg", header: "CGST (books | 2B)", cell: (x) => <span className="tabular text-xs">{pair(x.cgst)}</span> },
    { key: "ig", header: "IGST (books | 2B)", cell: (x) => <span className="tabular text-xs">{pair(x.igst)}</span> },
    { key: "n", header: "Notes", cell: ({ r }) => <span className="text-xs text-slate-500">{r.notes[0] ?? ""}</span> },
    { key: "st", header: "Status", cell: ({ r }) => <RecordStatusChip s={r.status} /> },
  ];

  return (
    <>
      <PageHeader title="Reconciliations" subtitle="Every record is labelled matched, mismatched or unmatched. Differences within ₹1 are treated as rounding." />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Tabs value={t} onChange={(v) => { setTab(v); setStatus(""); setQ(""); }} tabs={[{ id: "vendor", label: "Vendors" }, { id: "aggregator", label: "Aggregators & bank" }, { id: "gst", label: "GST" }]} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter"><option value="">All statuses</option><option value="matched">Matched</option><option value="mismatched">Mismatched</option><option value="unmatched">Unmatched</option></Select>
        {t === "vendor" && <Select value={vendor} onChange={(e) => setVendor(e.target.value)} aria-label="Vendor filter"><option value="">All vendors</option>{vendorNames.map((v) => <option key={v}>{v}</option>)}</Select>}
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-56" />
      </div>
      <Summary results={results} rate={recon.stats.byRecon[t].matchRate} />
      {t === "vendor" && <Card className="mt-5"><CardHeader title="Tally books vs vendor statements" subtitle="Invoices, payments and credit notes, matched per vendor. Vendors without an uploaded statement are not reconciled." /><DataTable rows={vendorRows} cols={vendorCols} rowKey={({ r }) => r.id} pageSize={25} dense /></Card>}
      {t === "aggregator" && (<>
        <Card className="mt-5"><CardHeader title="Settlement cycles vs bank credits" subtitle="Click a cycle to see its orders. Orders in a cycle inherit its status unless they have their own issue." />
          <DataTable rows={cycles} cols={cycleCols} rowKey={(c) => c.id} pageSize={20} onRowClick={(c) => setCycleSel(c.cycleId === cycleSel ? null : c.cycleId)} dense /></Card>
        {cycleSel && <Card className="mt-5"><CardHeader title={`Orders in ${cycleSel}`} subtitle="Paginated, 50 per page" /><DataTable rows={orders} cols={orderCols} rowKey={(o) => o.id} pageSize={50} dense /></Card>}
        <Card className="mt-5"><CardHeader title="Bank transactions vs Tally vouchers" subtitle="Receipts and payments matched by UTR, then by amount and date." /><DataTable rows={bankRows} cols={bankCols} rowKey={({ r }) => r.id} pageSize={25} dense /></Card>
      </>)}
      {t === "gst" && <Card className="mt-5"><CardHeader title="Tally input GST vs GSTR-2B" subtitle="Matched on supplier GSTIN and normalised invoice number. Monthly platform invoices are aggregated across weekly journals." /><DataTable rows={gstRows} cols={gstCols} rowKey={({ r }) => r.id} pageSize={30} dense /></Card>}
    </>
  );
}

export default function ReconciliationsPage() { return <Suspense fallback={null}><Inner /></Suspense>; }
