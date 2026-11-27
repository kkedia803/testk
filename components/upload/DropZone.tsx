"use client";
import { UploadCloud } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "../ui";

export function DropZone({ onFiles, disabled }: { onFiles: (files: File[]) => void; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) onFiles(Array.from(e.dataTransfer.files)); }}
      onClick={() => ref.current?.click()}
      role="button" tabIndex={0} aria-label="Upload files"
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && ref.current?.click()}
      className={cn("flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors", over ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white hover:border-indigo-400 hover:bg-slate-50")}
    >
      <div className="mb-3 rounded-full bg-indigo-50 p-3 text-indigo-600"><UploadCloud className="h-7 w-7" /></div>
      <p className="text-base font-semibold text-slate-900">Drop files here, or click to browse</p>
      <p className="mt-1 max-w-xl text-sm text-slate-500">Tally Day Book / ledger exports, Swiggy and Zomato payout reports, bank statements, GSTR-2B, and vendor statements (PDF, Excel or a phone photo). Max 4 MB per file.</p>
      <input ref={ref} data-testid="file-input" type="file" multiple className="hidden" accept=".xlsx,.xls,.csv,.pdf,.jpg,.jpeg,.png,.webp,.txt,.docx" onChange={(e) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
    </div>
  );
}
