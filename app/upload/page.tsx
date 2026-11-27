"use client";
import { Download, FileText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DataTable, type Col } from "@/components/data/DataTable";
import { OutletTag } from "@/components/data/chips";
import { Badge, Button, Card, CardHeader, PageHeader, Select, Spinner } from "@/components/ui";
import { DropZone } from "@/components/upload/DropZone";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import { ingestFiles, ingestOne, reconcile } from "@/lib/client/pipeline";
import { loadBlob, useStore } from "@/lib/client/store";
import { toast } from "@/lib/client/toast";
import type { FileKind, OutletId, UploadedFile } from "@/lib/domain/types";

export const KIND_LABEL: Record<FileKind, string> = {
  tally_daybook: "Tally Day Book", tally_ledger: "Tally ledger", swiggy_payout: "Swiggy payout", zomato_payout: "Zomato settlement", bank_statement: "Bank statement", gstr2b: "GSTR-2B", vendor_statement: "Vendor statement",
};
const MODE_LABEL: Record<string, string> = { ai: "AI extraction", "local-excel": "Excel parsing", "local-pdf": "PDF text layer", "demo-fixture": "Demo extraction", manual: "Manual entry" };
const STATUS_TONE: Record<UploadedFile["status"], string> = { parsed: "emerald", needs_review: "amber", rejected: "rose", error: "rose", processing: "indigo" };
const STATUS_LABEL: Record<UploadedFile["status"], string> = { parsed: "Read", needs_review: "Needs review", rejected: "Rejected", error: "Error", processing: "Processing" };

function RetryCell({ f }: { f: UploadedFile }) {
  const [kind, setKind] = useState<FileKind>("vendor_statement");
  const [outlet, setOutlet] = useState<"" | OutletId>("");
  const [busy, setBusy] = useState(false);
  const remove = useStore((s) => s.removeFile);
  if (!(f.rejectCode === "UNRECOGNISED" || f.rejectCode === "PARSE_FAILED")) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <Select value={kind} onChange={(e) => setKind(e.target.value as FileKind)} className="py-1 text-xs">{(Object.keys(KIND_LABEL) as FileKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select>
      <Select value={outlet} onChange={(e) => setOutlet(e.target.value as "" | OutletId)} className="py-1 text-xs"><option value="">Outlet: auto</option><option value="KOR">Koramangala</option><option value="IND">Indiranagar</option></Select>
      <Button size="sm" variant="outline" loading={busy} onClick={async () => {
        setBusy(true);
        const blob = await loadBlob(f.id);
        if (!blob) { toast("error", "The original file is no longer stored. Upload it again."); setBusy(false); return; }
        const ok = await ingestOne(new File([blob], f.name, { type: f.mime }), f.origin, { kindOverride: kind, outletOverride: outlet || null });
        if (ok) { remove(f.id); await reconcile(); }
        setBusy(false);
      }}>Retry as chosen type</Button>
    </div>
  );
}

export default function UploadPage() {
  const files = useStore((s) => s.files);
  const queue = useStore((s) => s.queue);
  const remove = useStore((s) => s.removeFile);
  const busy = queue.some((q) => q.stage === "classifying" || q.stage === "parsing");

  const cols: Col<UploadedFile>[] = [
    { key: "at", header: "Uploaded", cell: (f) => <span className="text-xs text-slate-600">{new Date(f.uploadedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>, sort: (f) => f.uploadedAt },
    { key: "name", header: "File", cell: (f) => (<div className="max-w-xs"><p className="truncate font-medium text-slate-900" title={f.name}>{f.name}</p>{f.status === "rejected" && <><p className="mt-1 text-xs text-rose-700">{f.rejectReason}</p><RetryCell f={f} /></>}{f.warnings.slice(0, 2).map((w, i) => <p key={i} className="mt-1 text-xs text-amber-700">{w}</p>)}</div>), sort: (f) => f.name },
    { key: "kind", header: "Detected as", cell: (f) => (f.kind ? <Badge tone="indigo">{KIND_LABEL[f.kind]}</Badge> : <span className="text-slate-400">–</span>) },
    { key: "outlet", header: "Outlet", cell: (f) => (f.outletId ? <OutletTag o={f.outletId} /> : <span className="text-slate-400">–</span>) },
    { key: "rows", header: "Rows", cell: (f) => <span className="tabular">{f.rowCount ? f.rowCount.toLocaleString("en-IN") : "–"}</span>, align: "right", sort: (f) => f.rowCount },
    { key: "mode", header: "Method", cell: (f) => (f.extractionMode ? <Badge tone={f.extractionMode === "ai" ? "emerald" : f.extractionMode === "demo-fixture" ? "amber" : "slate"}>{MODE_LABEL[f.extractionMode]}</Badge> : <span className="text-slate-400">–</span>) },
    { key: "status", header: "Status", cell: (f) => <Badge tone={STATUS_TONE[f.status]}>{STATUS_LABEL[f.status]}{f.rejectCode ? ` · ${f.rejectCode}` : ""}</Badge> },
    { key: "act", header: "", align: "right", cell: (f) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {f.kind === "vendor_statement" && f.status !== "rejected" && <Link href={`/extraction/${f.id}`}><Button size="sm" variant="ghost">Review</Button></Link>}
        {f.status !== "rejected" && <Button size="sm" variant="ghost" aria-label="Download original" onClick={async () => { const b = await loadBlob(f.id); if (!b) return toast("warn", "The original is no longer stored."); const u = URL.createObjectURL(b); const a = document.createElement("a"); a.href = u; a.download = f.name; a.click(); URL.revokeObjectURL(u); }}><Download className="h-4 w-4" /></Button>}
        <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => { remove(f.id); toast("info", `Removed ${f.name}.`); void reconcile(); }}><Trash2 className="h-4 w-4" /></Button>
      </div>) },
  ];

  return (
    <>
      <PageHeader title="Upload files" subtitle="Add your Tally exports, aggregator payout reports, bank statement, GSTR-2B and vendor statements. Files are read on the server; nothing is stored there, your workspace lives in this browser." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2"><DropZone onFiles={(fs) => void ingestFiles(fs)} disabled={busy} /></div>
        <Card className="flex flex-col justify-between p-5">
          <div><h3 className="font-semibold">No files handy?</h3><p className="mt-1 text-sm text-slate-500">Load the bundled October 2026 sample: 15 realistic files for two restaurants, with 25 issues planted on purpose.</p></div>
          <div className="mt-4 space-y-2"><LoadSampleButton /><Link href="/samples" className="block text-center text-xs font-medium text-indigo-600">Browse and download the sample files →</Link></div>
        </Card>
      </div>
      {queue.length > 0 && (
        <Card className="mt-6"><CardHeader title="Processing" />
          <ul className="divide-y divide-slate-100">{queue.map((q) => (
            <li key={q.id} className="flex items-center gap-3 px-5 py-2.5 text-sm"><FileText className="h-4 w-4 text-slate-400" /><span className="flex-1 truncate">{q.name}</span>
              {q.stage === "classifying" && <span className="flex items-center gap-1.5 text-slate-500"><Spinner />Classifying…</span>}{q.stage === "parsing" && <span className="flex items-center gap-1.5 text-indigo-600"><Spinner />Reading…</span>}
              {q.stage === "done" && <Badge tone="emerald">Done</Badge>}{q.stage === "rejected" && <span className="max-w-md truncate text-xs text-rose-700">{q.message}</span>}</li>))}</ul></Card>
      )}
      <Card className="mt-6">
        <CardHeader title="Upload history" subtitle="Every upload is recorded, including rejected files and why they were rejected." />
        <DataTable rows={files} cols={cols} rowKey={(f) => f.id} pageSize={20} initialSort={{ key: "at", dir: "desc" }}
          empty={<div className="px-6 py-12 text-center text-sm text-slate-500">No uploads yet.</div>} />
      </Card>
    </>
  );
}
