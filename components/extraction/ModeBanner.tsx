import { Bot, FileText, FlaskConical, PenLine } from "lucide-react";
import type { ExtractionMode } from "@/lib/domain/types";

const COPY: Record<ExtractionMode, { icon: React.ReactNode; tone: string; title: (m?: string) => string; body: string }> = {
  ai: { icon: <Bot className="h-4 w-4" />, tone: "border-emerald-200 bg-emerald-50 text-emerald-900", title: (m) => `AI extraction${m ? ` (${m})` : ""}`, body: "Rows were read by a vision-language model. Low-confidence rows are highlighted; check them against the original." },
  "local-pdf": { icon: <FileText className="h-4 w-4" />, tone: "border-slate-200 bg-slate-50 text-slate-800", title: () => "Local text-layer parsing", body: "Rows were rebuilt from the PDF's text positions without AI. Scanned PDFs need AI mode." },
  "local-excel": { icon: <FileText className="h-4 w-4" />, tone: "border-slate-200 bg-slate-50 text-slate-800", title: () => "Excel parsing", body: "Rows were read directly from the spreadsheet using header detection." },
  "demo-fixture": { icon: <FlaskConical className="h-4 w-4" />, tone: "border-amber-200 bg-amber-50 text-amber-900", title: () => "Demo extraction", body: "A pre-recorded result for the bundled sample photo, not live OCR. In production, AI mode would read any photo. Correct the highlighted row below to see its exception disappear." },
  manual: { icon: <PenLine className="h-4 w-4" />, tone: "border-rose-200 bg-rose-50 text-rose-900", title: () => "Manual entry", body: "Photo extraction needs AI mode. Set ANTHROPIC_API_KEY or enter the rows by hand." },
};

export function ModeBanner({ mode, model }: { mode: ExtractionMode; model?: string }) {
  const c = COPY[mode];
  return <div className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${c.tone}`}><span className="mt-0.5">{c.icon}</span><div><p className="font-semibold">{c.title(model)}</p><p className="mt-0.5 opacity-90">{c.body}</p></div></div>;
}
