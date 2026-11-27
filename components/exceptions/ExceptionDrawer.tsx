"use client";
import { ArrowRight, CheckCircle2, ChevronsRight, Clipboard, ExternalLink, MessageSquare, RotateCcw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Money, OutletTag, SeverityBadge, SourceTag, SOURCE_LABEL, StatusChip } from "../data/chips";
import { Badge, Button, Card, Select, Sheet, Textarea, cn } from "../ui";
import { buildRecordIndex } from "@/lib/client/records";
import { statusOf } from "@/lib/client/selectors";
import { useStore } from "@/lib/client/store";
import { toast } from "@/lib/client/toast";
import { fmtDateShort } from "@/lib/domain/dates";
import { formatINR } from "@/lib/domain/format";
import type { Exception, SourceKind } from "@/lib/domain/types";
import { applyAction, newState, type WorkflowAction } from "@/lib/exceptions/workflow";

export function ExceptionDrawer({ ex, onClose, onOpen }: { ex: Exception | null; onClose: () => void; onOpen: (id: string) => void }) {
  const recon = useStore((s) => s.recon);
  const datasets = useStore((s) => s.datasets);
  const states = useStore((s) => s.exceptionStates);
  const setState = useStore((s) => s.setExceptionState);
  const log = useStore((s) => s.log);
  const analyst = useStore((s) => s.settings.analystName);
  const [comment, setComment] = useState("");
  const [note, setNote] = useState("");
  const [escalateTo, setEscalateTo] = useState("Founder");
  const index = useMemo(() => buildRecordIndex(Object.values(datasets), recon), [datasets, recon]);
  const result = ex?.matchResultId ? recon?.results.find((r) => r.id === ex.matchResultId) : undefined;

  const run = (action: WorkflowAction) => {
    if (!ex) return;
    try {
      const cur = states[ex.id] ?? newState(ex.defaultStatus);
      setState(ex.id, applyAction(cur, action, analyst));
      log("info", "workflow", `${ex.title}: ${action.type === "status" ? `marked ${action.to.replace("_", " ")}` : action.type === "escalate" ? `escalated to ${action.to}` : action.type === "comment" ? "comment added" : "updated"}.`);
      if (action.type === "comment") setComment(""); else setNote("");
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Action failed.");
    }
  };

  if (!ex) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const st = states[ex.id] ?? newState(ex.defaultStatus);
  const status = statusOf(ex, states);
  const groups = ex.recordIds.map((g) => ({ side: g.side, recs: g.ids.map((id) => index.get(id)).filter((x): x is NonNullable<typeof x> => !!x) }));
  const related = ex.relatedExceptionIds.map((id) => recon?.exceptions.find((e) => e.id === id)).filter((e): e is Exception => !!e);
  const a = ex.recommendedAction;

  return (
    <Sheet open onClose={onClose} width="max-w-3xl" title={
      <div><div className="flex flex-wrap items-center gap-2"><SeverityBadge s={ex.severity} /><StatusChip s={status} /><OutletTag o={ex.outletId} />{ex.lowConfidenceSource && <Badge tone="amber"><ShieldAlert className="h-3 w-3" />Low-confidence source</Badge>}</div>
        <h2 className="mt-2 text-base font-semibold leading-snug text-slate-900">{ex.title}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{ex.counterparty} · {fmtDateShort(ex.date)} · {ex.ruleId} · <Money p={ex.amount} className="font-semibold text-slate-800" /></p></div>
    }>
      <div className="space-y-6 p-5">
        <section><p className="text-sm leading-6 text-slate-700">{ex.explanation}</p></section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Source records side by side</h3>
          <div className={cn("grid gap-3", groups.filter((g) => g.recs.length).length > 1 ? "md:grid-cols-2" : "")}>
            {groups.filter((g) => g.recs.length).map((g) => (
              <Card key={g.side} className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2"><SourceTag s={g.side as SourceKind} /><span className="text-xs text-slate-500">{g.recs.length} record{g.recs.length > 1 ? "s" : ""}</span></div>
                <div className="max-h-72 divide-y divide-slate-100 overflow-auto scroll-thin">
                  {g.recs.slice(0, 4).map((r) => (
                    <div key={r.id} className="px-3 py-2.5">
                      <div className="flex items-start justify-between gap-2"><p className="text-sm font-medium text-slate-900">{r.title}</p>
                        {r.fileId && <Link href={`/extraction/${r.fileId}`} className={cn("text-[11px] text-indigo-600", r.source !== "vendor" && "hidden")}>source <ExternalLink className="inline h-3 w-3" /></Link>}</div>
                      <dl className="mt-1.5 grid grid-cols-[110px_1fr] gap-x-2 gap-y-1 text-xs">
                        {r.fields.map(([k, v]) => { const hit = result?.diffs.some((d) => !d.withinTolerance && k.toLowerCase().includes(String(d.field).split(" ")[0].toLowerCase())); return (<div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className={cn("break-words text-slate-800 tabular", hit && "rounded bg-rose-50 px-1 font-semibold text-rose-700")}>{v}</dd></div>); })}
                      </dl>
                      {r.fileId && <p className="mt-1.5 text-[11px] text-slate-400">{r.page ? `page ${r.page}` : r.row ? `row ${r.row}` : ""}</p>}
                    </div>
                  ))}
                  {g.recs.length > 4 && <p className="px-3 py-2 text-xs text-slate-500">+ {g.recs.length - 4} more records</p>}
                </div>
              </Card>
            ))}
            {groups.every((g) => g.recs.length === 0) && <p className="text-sm text-slate-500">Source records are no longer in the workspace. Evidence below was captured at reconciliation time.</p>}
          </div>
          {result && result.diffs.length > 0 && (
            <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-1.5 text-left font-medium">Field</th><th className="px-3 py-1.5 text-right font-medium">Left</th><th className="px-3 py-1.5 text-right font-medium">Right</th><th className="px-3 py-1.5 text-right font-medium">Difference</th></tr></thead>
                <tbody>{result.diffs.map((d) => (
                  <tr key={d.field} className={cn("border-t border-slate-100", !d.withinTolerance && "bg-rose-50/60")}><td className="px-3 py-1.5 capitalize">{d.field}</td><td className="px-3 py-1.5 text-right tabular">{typeof d.left === "number" ? formatINR(d.left) : d.left}</td><td className="px-3 py-1.5 text-right tabular">{typeof d.right === "number" ? formatINR(d.right) : d.right}</td><td className={cn("px-3 py-1.5 text-right tabular", !d.withinTolerance && "font-semibold text-rose-700")}>{d.deltaPaise !== undefined ? formatINR(d.deltaPaise) : ""}</td></tr>))}</tbody></table>
            </div>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Evidence</h3>
          <ul className="space-y-1.5 text-sm">{ex.evidence.map((e, i) => (<li key={i} className="flex gap-2"><span className="w-40 shrink-0 text-slate-500">{e.label}</span><span className="text-slate-800">{e.value}</span>{e.source && <span className="ml-auto text-[11px] text-slate-400">{SOURCE_LABEL[e.source]}</span>}</li>))}</ul>
        </section>

        <section className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-700"><ChevronsRight className="h-4 w-4" />Recommended action</h3>
          <p className="mt-2 text-sm font-medium leading-6 text-slate-900">{a.summary}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">{a.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600"><Badge tone="indigo">Owner: {a.owner}</Badge>{a.dueHint && <Badge tone="amber">{a.dueHint}</Badge>}
            {a.draftMessage && <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(a.draftMessage!); toast("success", "Draft message copied."); }}><Clipboard className="h-3.5 w-3.5" />Copy draft message</Button>}</div>
          {a.draftMessage && <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-white p-3 text-xs leading-5 text-slate-700 ring-1 ring-indigo-100">{a.draftMessage}</pre>}
        </section>

        {related.length > 0 && (
          <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Related exceptions</h3>
            <ul className="space-y-1">{related.map((r) => (<li key={r.id}><button onClick={() => onOpen(r.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50"><SeverityBadge s={r.severity} /><span className="flex-1 truncate">{r.title}</span><ArrowRight className="h-3.5 w-3.5 text-slate-400" /></button></li>))}</ul></section>
        )}

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Workflow</h3>
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap gap-2">
              {status !== "resolved" && <Button size="sm" onClick={() => run({ type: "status", to: "resolved", note: note || undefined })}><CheckCircle2 className="h-4 w-4" />Resolve</Button>}
              {(status === "open") && <Button size="sm" variant="outline" onClick={() => run({ type: "status", to: "in_review" })}>Start review</Button>}
              {status === "resolved" && <Button size="sm" variant="outline" onClick={() => run({ type: "status", to: "open" })}><RotateCcw className="h-4 w-4" />Reopen</Button>}
              {status !== "resolved" && status !== "expected" && (<span className="inline-flex items-center gap-1.5"><Select value={escalateTo} onChange={(e) => setEscalateTo(e.target.value)} className="py-1.5 text-xs"><option>Founder</option><option>CA</option><option>Platform POC</option></Select><Button size="sm" variant="outline" onClick={() => run({ type: "escalate", to: escalateTo, note: note || undefined })}>Escalate</Button></span>)}
            </div>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for resolve / escalate" />
          </div>
          <div className="mt-4">
            <div className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-slate-400" /><span className="text-sm font-medium">Comments ({st.comments.length})</span></div>
            <ul className="mt-2 space-y-2">{st.comments.map((c) => (<li key={c.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm"><p className="text-xs text-slate-500"><b className="text-slate-700">{c.author}</b> · {new Date(c.at).toLocaleString("en-IN")}</p><p className="mt-0.5 text-slate-800">{c.text}</p></li>))}</ul>
            <div className="mt-2 flex gap-2"><Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment…" /><Button variant="outline" disabled={!comment.trim()} onClick={() => run({ type: "comment", text: comment })}>Post</Button></div>
          </div>
          {st.history.length > 0 && (
            <div className="mt-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">History</p>
              <ol className="mt-2 space-y-1.5 border-l-2 border-slate-200 pl-4 text-xs text-slate-600">{st.history.map((h, i) => (<li key={i}><b>{h.from.replace("_", " ")} → {h.to.replace("_", " ")}</b> · {new Date(h.at).toLocaleString("en-IN")}{h.note ? ` · ${h.note}` : ""}</li>))}</ol></div>
          )}
        </section>
      </div>
    </Sheet>
  );
}
