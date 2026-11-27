"use client";
import Link from "next/link";
import { ModeBanner } from "@/components/extraction/ModeBanner";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { LoadSampleButton } from "@/components/upload/LoadSampleButton";
import { useStore } from "@/lib/client/store";
import { FileSearch } from "lucide-react";

export default function ExtractionList() {
  const datasets = useStore((s) => s.datasets);
  const files = useStore((s) => s.files);
  const stmts = Object.values(datasets).flatMap((d) => (d.kind === "vendor_statement" ? [d] : []));
  return (
    <>
      <PageHeader title="Extraction review" subtitle="Vendor statements are turned into rows automatically (Excel, PDF, photo). Check low-confidence rows and correct them before matching." />
      {stmts.length === 0 ? <EmptyState icon={<FileSearch className="h-6 w-6" />} title="No vendor statements yet" body="Upload a vendor statement as PDF, Excel or a photo, or load the sample data." action={<LoadSampleButton />} /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {stmts.map((d) => {
            const f = files.find((x) => x.id === d.fileId);
            const low = d.lines.filter((l) => l.confidence < 0.85 && !l.edited).length;
            return (
              <Card key={d.fileId} className="p-5">
                <div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-slate-900">{d.vendorName}</p><p className="text-xs text-slate-500">{f?.name}</p></div>
                  {d.extraction.reviewed ? <Badge tone="emerald">Reviewed</Badge> : low ? <Badge tone="amber">{low} to review</Badge> : <Badge>Looks good</Badge>}</div>
                <div className="mt-3"><ModeBanner mode={d.extraction.mode} model={d.extraction.model} /></div>
                <div className="mt-3 flex items-center justify-between text-sm text-slate-600"><span>{d.lines.length} rows</span><Link href={`/extraction/${d.fileId}`}><Button size="sm">Open</Button></Link></div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
