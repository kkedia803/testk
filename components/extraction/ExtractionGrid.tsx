"use client";
import { AlertCircle, CheckCircle2, Plus, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { ConfidenceBadge } from "../data/chips";
import { Badge, Button, Card, Select, cn } from "../ui";
import { parseAmount } from "@/lib/domain/money";
import { normInvoiceNo } from "@/lib/domain/normalise";
import type { VendorDocType, VendorInvoice } from "@/lib/domain/types";

const TYPES: VendorDocType[] = ["invoice", "payment", "credit_note", "debit_note", "opening", "other"];
const cell = "w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-sm hover:border-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none";

export function ExtractionGrid({ lines, onSave, onReviewed, onlyLow }: { lines: VendorInvoice[]; onSave: (l: VendorInvoice[]) => void; onReviewed: (l: VendorInvoice[]) => void; onlyLow: boolean }) {
  const [rows, setRows] = useState<VendorInvoice[]>(lines);
  const [hist, setHist] = useState<VendorInvoice[][]>([]);
  const [ver, setVer] = useState(0);
  const dirty = JSON.stringify(rows) !== JSON.stringify(lines);
  const original = new Map(lines.map((l) => [l.id, l]));

  const commit = (next: VendorInvoice[]) => { setHist((h) => [...h.slice(-9), rows]); setRows(next); };
  const patch = (id: string, p: Partial<VendorInvoice>) => commit(rows.map((r) => (r.id === id ? { ...r, ...p, edited: true, confidence: Math.max(r.confidence, 0.99) } : r)));
  // running balance check: previous balance + debit - credit = balance
  const checks = rows.map((r, i) => {
    const prev = [...rows.slice(0, i)].reverse().find((x) => x.balance !== null)?.balance;
    if (r.balance === null || prev === undefined || prev === null || r.docType === "opening") return null;
    return Math.abs(prev + r.debit - r.credit - r.balance) <= 100;
  });
  const visible = rows.map((r, i) => ({ r, i })).filter(({ r }) => !onlyLow || (r.confidence < 0.85 && !r.edited));

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2 text-sm text-slate-600"><span className="font-medium text-slate-900">{rows.length} rows</span>{dirty && <Badge tone="amber">Unsaved changes</Badge>}</div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={!hist.length} onClick={() => { setRows(hist[hist.length - 1]); setHist((h) => h.slice(0, -1)); setVer((v) => v + 1); }}><Undo2 className="h-4 w-4" />Undo</Button>
          <Button size="sm" variant="outline" onClick={() => commit([...rows, { id: `vend:manual:${Date.now()}`, source: "vendor", vendorKey: rows[0]?.vendorKey ?? "VND", vendorName: rows[0]?.vendorName ?? "", vendorGstin: rows[0]?.vendorGstin ?? null, date: "2026-10-31", docType: "invoice", docNo: "", docNoNorm: "", description: "Added manually", debit: 0, credit: 0, balance: null, shipTo: null, confidence: 1, extractionMode: "manual", edited: true, ref: rows[0]?.ref ?? { fileId: "", fileName: "" } }])}><Plus className="h-4 w-4" />Add row</Button>
          <Button size="sm" disabled={!dirty} onClick={() => onSave(rows)}>Save corrections</Button>
          <Button size="sm" variant="secondary" onClick={() => onReviewed(rows)}><CheckCircle2 className="h-4 w-4" />Mark reviewed</Button>
        </div>
      </div>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{["Date", "Type", "Doc no", "Description", "Debit (₹)", "Credit (₹)", "Balance", "Confidence", ""].map((h) => <th key={h} className={cn("px-3 py-2 font-medium", (h === "Balance" || h === "Description") && "hidden 2xl:table-cell")}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map(({ r, i }) => (
              <tr key={`${r.id}:${ver}`} className={cn(r.confidence < 0.6 && !r.edited && "bg-rose-50/50", r.edited && "bg-indigo-50/40")}>
                <td className="px-2 py-1"><input type="date" className={cell} defaultValue={r.date ?? ""} onBlur={(e) => e.target.value !== (r.date ?? "") && patch(r.id, { date: e.target.value })} /></td>
                <td className="px-2 py-1"><Select className="w-28 border-transparent bg-transparent py-1 text-sm" value={r.docType} onChange={(e) => patch(r.id, { docType: e.target.value as VendorDocType })}>{TYPES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}</Select></td>
                <td className="px-2 py-1"><input className={cn(cell, "w-28")} defaultValue={r.docNo ?? ""} onBlur={(e) => e.target.value !== (r.docNo ?? "") && patch(r.id, { docNo: e.target.value || null, docNoNorm: e.target.value ? normInvoiceNo(e.target.value) : null })} /></td>
                <td className="hidden px-2 py-1 2xl:table-cell"><input className={cn(cell, "min-w-32")} defaultValue={r.description} onBlur={(e) => e.target.value !== r.description && patch(r.id, { description: e.target.value })} /></td>
                <td className="px-2 py-1"><input inputMode="decimal" className={cn(cell, "w-28 text-right tabular", original.get(r.id) && original.get(r.id)!.debit !== r.debit && "font-semibold text-indigo-700")} defaultValue={r.debit ? (r.debit / 100).toFixed(2) : ""} onBlur={(e) => { const p = parseAmount(e.target.value); if (p !== r.debit) patch(r.id, { debit: p }); }} /></td>
                <td className="px-2 py-1"><input inputMode="decimal" className={cn(cell, "w-28 text-right tabular")} defaultValue={r.credit ? (r.credit / 100).toFixed(2) : ""} onBlur={(e) => { const p = parseAmount(e.target.value); if (p !== r.credit) patch(r.id, { credit: p }); }} /></td>
                <td className="hidden px-3 py-1 text-right tabular text-slate-600 2xl:table-cell">{r.balance === null ? "–" : (r.balance / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                <td className="px-3 py-1"><div className="flex items-center gap-1.5">{r.edited ? <Badge tone="indigo">edited</Badge> : <ConfidenceBadge c={r.confidence} />}{checks[i] === true && <span title="Running balance checks out"><CheckCircle2 className="h-4 w-4 text-emerald-500" /></span>}{checks[i] === false && <span title="Running balance does not add up"><AlertCircle className="h-4 w-4 text-rose-500" /></span>}</div></td>
                <td className="px-2 py-1 text-right"><button aria-label="Delete row" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600" onClick={() => commit(rows.filter((x) => x.id !== r.id))}><Trash2 className="h-4 w-4" /></button></td>
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={9} className="px-4 py-8 text-center text-sm text-slate-500">{onlyLow ? "No rows need review." : "No rows."}</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
