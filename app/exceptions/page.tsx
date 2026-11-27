"use client";
import { Download, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { DataTable, type Col } from "@/components/data/DataTable";
import { Money, OutletTag, SeverityBadge, SourceTag, StatusChip, SOURCE_LABEL } from "@/components/data/chips";
import { ExceptionDrawer } from "@/components/exceptions/ExceptionDrawer";
import { Button, Card, EmptyState, Input, Modal, PageHeader, Select, Textarea } from "@/components/ui";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import { downloadExceptionsCsv } from "@/lib/client/api";
import { statusOf, useExceptions } from "@/lib/client/selectors";
import { useStore } from "@/lib/client/store";
import { toast } from "@/lib/client/toast";
import { useParam } from "@/lib/client/useParam";
import { fmtDateShort } from "@/lib/domain/dates";
import type { Exception, ExceptionStatus, Severity, SourceKind } from "@/lib/domain/types";
import { applyAction, newState } from "@/lib/exceptions/workflow";

const SEV_ORDER: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

function ExceptionsInner() {
  const recon = useStore((s) => s.recon);
  const { all, states } = useExceptions();
  const setState = useStore((s) => s.setExceptionState);
  const log = useStore((s) => s.log);
  const analyst = useStore((s) => s.settings.analystName);
  const [sev, setSev] = useParam("sev", "");
  const [status, setStatus] = useParam("status", "active");
  const [source, setSource] = useParam("source", "");
  const [recFilter, setRecFilter] = useParam("recon", "");
  const [type, setType] = useParam("type", "");
  const [q, setQ] = useParam("q", "");
  const [min, setMin] = useParam("min", "");
  const [id, setId] = useParam("id", "");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<null | { kind: "resolved" | "escalate" }>(null);
  const [note, setNote] = useState("");
  const [to, setTo] = useState("Founder");

  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const minP = min ? Number(min) * 100 : 0;
    return all.filter((e) => {
      const s = statusOf(e, states);
      if (status === "active" ? !(s === "open" || s === "in_review" || s === "escalated") : status !== "all" && s !== status) return false;
      if (sev && e.severity !== sev) return false;
      if (source && !e.sources.includes(source as SourceKind)) return false;
      if (recFilter && e.recon !== recFilter) return false;
      if (type && e.type !== type) return false;
      if (minP && e.amount < minP) return false;
      if (ql && !`${e.title} ${e.counterparty} ${Object.values(e.keys).join(" ")} ${e.explanation}`.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [all, states, status, sev, source, recFilter, type, q, min]);
  const types = useMemo(() => Array.from(new Set(all.map((e) => e.type))).sort(), [all]);
  const open = id ? recon?.exceptions.find((e) => e.id === id) ?? null : null;

  if (!recon) {
    return (
      <>
        <PageHeader title="Exceptions" subtitle="Every mismatch found by the reconciliation." />
        <EmptyState title="No reconciliation yet" body="Load the sample data or upload your files to see exceptions." action={<LoadSampleButton />} />
      </>
    );
  }

  const toggle = (eid: string) => setSel((s) => { const n = new Set(s); if (n.has(eid)) n.delete(eid); else n.add(eid); return n; });
  const applyBulk = (to_: ExceptionStatus | "escalate") => {
    let ok = 0;
    for (const eid of Array.from(sel)) {
      const e = recon.exceptions.find((x) => x.id === eid);
      if (!e) continue;
      try {
        const cur = states[eid] ?? newState(e.defaultStatus);
        setState(eid, to_ === "escalate" ? applyAction(cur, { type: "escalate", to, note: note || undefined }, analyst) : applyAction(cur, { type: "status", to: to_, note: note || undefined }, analyst));
        ok++;
      } catch { /* skip invalid transitions */ }
    }
    log("info", "workflow", `Bulk action applied to ${ok} of ${sel.size} exception(s).`);
    toast(ok ? "success" : "warn", `${ok} of ${sel.size} updated.`);
    setSel(new Set()); setBulk(null); setNote("");
  };

  const cols: Col<Exception>[] = [
    { key: "sel", header: <input type="checkbox" aria-label="Select all" checked={rows.length > 0 && rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />, cell: (r) => <input type="checkbox" aria-label="Select row" checked={sel.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.id)} /> },
    { key: "sev", header: "Severity", cell: (r) => <SeverityBadge s={r.severity} />, sort: (r) => SEV_ORDER[r.severity] },
    { key: "title", header: "Exception", cell: (r) => (<div className="max-w-xs xl:max-w-sm"><p className="truncate font-medium text-slate-900" title={r.title}>{r.title}</p><p className="truncate text-xs text-slate-500">{r.counterparty} · {r.ruleId}</p></div>), sort: (r) => r.title },
    { key: "outlet", header: "Outlet", cell: (r) => <OutletTag o={r.outletId} />, sort: (r) => r.outletId },
    { key: "src", header: "Sources", cell: (r) => <div className="flex items-center gap-1"><SourceTag s={r.primarySource} />{r.sources.length > 1 && <span className="text-xs text-slate-400">+{r.sources.length - 1}</span>}</div> },
    { key: "amount", header: "Impact", cell: (r) => <Money p={r.amount} className="font-medium" />, sort: (r) => r.amount, align: "right" },
    { key: "date", header: "Date", cell: (r) => <span className="whitespace-nowrap text-xs text-slate-600">{fmtDateShort(r.date)}</span>, sort: (r) => r.date },
    { key: "status", header: "Status", cell: (r) => <StatusChip s={statusOf(r, states)} /> },
    { key: "prio", header: "Priority", cell: (r) => <span className="tabular text-slate-700">{r.priority.toLocaleString("en-IN")}</span>, sort: (r) => r.priority, align: "right" },
  ];

  return (
    <>
      <PageHeader title="Exceptions" subtitle="Review each mismatch, see the source records side by side, and resolve, comment or escalate."
        actions={<Button variant="outline" onClick={() => void downloadExceptionsCsv(rows, states).then((ok) => toast(ok ? "success" : "error", ok ? "CSV downloaded." : "Export failed."))}><Download className="h-4 w-4" />Export CSV</Button>} />
      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <SlidersHorizontal className="h-4 w-4 text-slate-400" />
          <div className="relative w-64"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search counterparty, doc no, UTR…" className="pl-8" /></div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="active">Active</option><option value="all">All statuses</option><option value="open">Open</option><option value="in_review">In review</option><option value="escalated">Escalated</option><option value="resolved">Resolved</option><option value="expected">Expected</option></Select>
          <Select value={sev} onChange={(e) => setSev(e.target.value)} aria-label="Severity"><option value="">Any severity</option>{(["critical", "high", "medium", "low", "info"] as const).map((s) => <option key={s} value={s}>{s}</option>)}</Select>
          <Select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">Any source</option>{(Object.keys(SOURCE_LABEL) as SourceKind[]).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}</Select>
          <Select value={recFilter} onChange={(e) => setRecFilter(e.target.value)} aria-label="Reconciliation"><option value="">Any reconciliation</option><option value="vendor">Vendors</option><option value="aggregator">Aggregators & bank</option><option value="gst">GST</option></Select>
          <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">Any type</option>{types.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ").toLowerCase()}</option>)}</Select>
          <Input type="number" value={min} onChange={(e) => setMin(e.target.value)} placeholder="Min ₹" className="w-24" aria-label="Minimum amount" />
          <span className="ml-auto text-xs text-slate-500">{rows.length} of {all.length}</span>
        </div>
        {sel.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm"><b>{sel.size} selected</b>
            <Button size="sm" variant="outline" onClick={() => applyBulk("in_review")}>Mark in review</Button><Button size="sm" variant="outline" onClick={() => setBulk({ kind: "resolved" })}>Resolve…</Button><Button size="sm" variant="outline" onClick={() => setBulk({ kind: "escalate" })}>Escalate…</Button>
            <Button size="sm" variant="ghost" onClick={() => void downloadExceptionsCsv(rows.filter((r) => sel.has(r.id)), states)}>Export selected</Button><button className="ml-auto text-xs text-slate-500" onClick={() => setSel(new Set())}>Clear</button></div>
        )}
      </Card>
      <Card><DataTable rows={rows} cols={cols} rowKey={(r) => r.id} pageSize={50} onRowClick={(r) => setId(r.id)} initialSort={{ key: "prio", dir: "desc" }}
        empty={<div className="p-10 text-center text-sm text-slate-500">No exceptions match these filters. <Link href="/exceptions" className="text-indigo-600">Reset filters</Link></div>} /></Card>
      <ExceptionDrawer ex={open} onClose={() => setId("")} onOpen={(x) => setId(x)} />
      <Modal open={!!bulk} onClose={() => setBulk(null)} title={bulk?.kind === "resolved" ? `Resolve ${sel.size} exception(s)` : `Escalate ${sel.size} exception(s)`}
        footer={<><Button variant="outline" onClick={() => setBulk(null)}>Cancel</Button><Button onClick={() => applyBulk(bulk?.kind === "resolved" ? "resolved" : "escalate")}>Confirm</Button></>}>
        {bulk?.kind === "escalate" && <div className="mb-3"><label className="text-xs text-slate-500">Escalate to</label><Select value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full"><option>Founder</option><option>CA</option><option>Platform POC</option></Select></div>}
        <label className="text-xs text-slate-500">Note (optional)</label><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1" />
      </Modal>
    </>
  );
}

export default function ExceptionsPage() {
  return <Suspense fallback={null}><ExceptionsInner /></Suspense>;
}
