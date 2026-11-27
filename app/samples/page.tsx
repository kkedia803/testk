"use client";
import { Download, FileSpreadsheet, FileText, Image as ImageIcon } from "lucide-react";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { SeverityBadge } from "@/components/data/chips";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import manifest from "@/lib/config/manifest.json";
import { formatINR } from "@/lib/domain/format";
import type { Severity } from "@/lib/domain/types";

const icon = (f: string) => (f === "PDF" ? <FileText className="h-5 w-5" /> : f === "JPG" ? <ImageIcon className="h-5 w-5" /> : <FileSpreadsheet className="h-5 w-5" />);

export default function SamplesPage() {
  return (
    <>
      <PageHeader title="Sample data" subtitle="Synthetic October 2026 data for Saffron Spoon Hospitality (2 outlets, Swiggy + Zomato, 8 vendors). Formats mimic real exports; Swiggy and Zomato layouts are simulated because official formats are not public."
        actions={<LoadSampleButton />} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {manifest.files.map((f) => (
          <Card key={f.name} className="p-4">
            <div className="flex items-start gap-3"><div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">{icon(f.format)}</div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold" title={f.name}>{f.name}</p><p className="mt-0.5 text-xs leading-5 text-slate-500">{f.description}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5"><Badge>{f.format}</Badge>{!f.autoLoad && <Badge tone="amber">download only</Badge>}{f.contains.map((c) => <Badge key={c} tone="indigo">{c}</Badge>)}</div></div>
              <a href={`/samples/${encodeURIComponent(f.name)}`} download aria-label={`Download ${f.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Download className="h-4 w-4" /></a></div>
          </Card>
        ))}
      </div>
      <Card className="mt-6"><CardHeader title="Files that should be rejected" subtitle="Upload these on the Upload page to see validation and clear error messages." />
        <ul className="divide-y divide-slate-100 text-sm">{["meeting_notes.txt", "corrupted_statement.xlsx", "blank.pdf"].map((n) => <li key={n} className="flex items-center justify-between px-5 py-2.5"><span className="font-mono text-xs">{n}</span><a className="text-xs font-medium text-indigo-600" href={`/samples/invalid/${n}`} download>Download</a></li>)}</ul></Card>
      <Card className="mt-6"><CardHeader title="Issues planted on purpose" subtitle={`The engine should find all ${manifest.expectedExceptions.length}. The headline cash at risk is ${formatINR(manifest.totals.cashAtRiskPaise)}.`} />
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">Id</th><th className="px-4 py-2">Type</th><th className="px-4 py-2">Severity</th><th className="px-4 py-2 text-right">Impact</th><th className="px-4 py-2">What was planted</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{manifest.expectedExceptions.map((p) => <tr key={p.plantId}><td className="px-4 py-2 font-mono text-xs">{p.plantId.replace("T-", "T ")}</td><td className="px-4 py-2 text-xs">{p.type}</td><td className="px-4 py-2"><SeverityBadge s={p.severity as Severity} /></td><td className="px-4 py-2 text-right tabular">{formatINR(p.impactPaise)}</td><td className="px-4 py-2 text-xs text-slate-600">{p.description}</td></tr>)}</tbody></table></div></Card>
      <Card className="mt-6"><CardHeader title="Negative controls" subtitle="These look suspicious but must NOT raise exceptions." />
        <ul className="divide-y divide-slate-100 text-sm">{manifest.negativeControls.map((c) => <li key={c.id} className="flex gap-3 px-5 py-2.5"><Badge tone="emerald">{c.id}</Badge><span className="text-slate-600">{c.description}</span></li>)}</ul></Card>
    </>
  );
}
