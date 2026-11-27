"use client";
import { ArrowLeft, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ExtractionGrid } from "@/components/extraction/ExtractionGrid";
import { ModeBanner } from "@/components/extraction/ModeBanner";
import { SourcePreview } from "@/components/extraction/SourcePreview";
import { Badge, Button, EmptyState, PageHeader } from "@/components/ui";
import { reconcile } from "@/lib/client/pipeline";
import { loadBlob, useStore } from "@/lib/client/store";
import { toast } from "@/lib/client/toast";
import type { VendorInvoice } from "@/lib/domain/types";

export default function ExtractionDetail() {
  const { fileId } = useParams<{ fileId: string }>();
  const ds = useStore((s) => s.datasets[fileId]);
  const file = useStore((s) => s.files.find((f) => f.id === fileId));
  const update = useStore((s) => s.updateVendorLines);
  const addFile = useStore((s) => s.addFile);
  const settings = useStore((s) => s.settings);
  const [onlyLow, setOnlyLow] = useState(false);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);

  if (!ds || ds.kind !== "vendor_statement" || !file) return <EmptyState title="Statement not found" body="It may have been removed from the workspace." action={<Link href="/extraction"><Button>Back to list</Button></Link>} />;

  const save = async (rows: VendorInvoice[], reviewed?: boolean) => {
    update(fileId, rows, reviewed);
    setVersion((v) => v + 1);
    toast("success", reviewed ? "Marked as reviewed." : "Corrections saved.");
    await reconcile();
  };
  const rerun = async () => {
    const blob = await loadBlob(fileId);
    if (!blob) return toast("error", "The original file is no longer stored.");
    setBusy(true);
    const fd = new FormData();
    fd.set("file", new File([blob], file.name, { type: file.mime }));
    fd.set("fileId", fileId);
    if (settings.forceLocalExtraction) fd.set("forceLocal", "true");
    const res = await fetch("/api/extract", { method: "POST", body: fd }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast("error", res?.error?.message ?? "Extraction failed.");
    addFile({ ...file, ...res.data.file, uploadedAt: file.uploadedAt, origin: file.origin }, res.data.dataset);
    setVersion((v) => v + 1);
    toast("success", `Re-extracted with ${res.data.dataset.extraction.mode}.`);
    await reconcile();
  };
  const low = ds.lines.filter((l) => l.confidence < 0.85 && !l.edited).length;

  return (
    <>
      <Link href="/extraction" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />All statements</Link>
      <PageHeader title={ds.vendorName} subtitle={`${file.name} · ${ds.vendorGstin ?? "GSTIN not found"}`}
        actions={<><Badge tone={ds.extraction.reviewed ? "emerald" : "amber"}>{ds.extraction.reviewed ? "Reviewed" : "Not reviewed"}</Badge><Button variant="outline" size="sm" loading={busy} onClick={() => void rerun()}>{!busy && <RefreshCw className="h-4 w-4" />}Re-run extraction</Button></>} />
      <div className="mb-4 space-y-3"><ModeBanner mode={ds.extraction.mode} model={ds.extraction.model} />
        {low > 0 && <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"><span><b>{low} row{low > 1 ? "s need" : " needs"} review.</b> Fix them and save to re-run matching.</span><Button size="sm" variant="outline" onClick={() => setOnlyLow((v) => !v)}>{onlyLow ? "Show all rows" : "Show only these"}</Button></div>}
        {ds.extraction.warnings.filter((w) => !w.startsWith("Demo extraction")).map((w, i) => <p key={i} className="text-xs text-amber-700">{w}</p>)}</div>
      <div className="grid gap-4 xl:grid-cols-7">
        <div className="xl:col-span-2"><SourcePreview fileId={fileId} mime={file.mime} name={file.name} /></div>
        <div className="xl:col-span-5"><ExtractionGrid key={`${fileId}:${version}`} lines={ds.lines} onlyLow={onlyLow} onSave={(r) => void save(r)} onReviewed={(r) => void save(r, true)} /></div>
      </div>
    </>
  );
}
