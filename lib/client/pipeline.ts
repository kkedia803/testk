"use client";
import { ingest, reconcileRemote } from "./api";
import { saveBlob, useStore } from "./store";
import { downscaleImage } from "./image-downscale";
import { newState } from "../exceptions/workflow";
import type { ExceptionState, FileKind, OutletId, ParsedDataset, UploadedFile } from "../domain/types";
import manifest from "../config/manifest.json";

const MAX_BYTES = 4 * 1024 * 1024;
const uid = () => "f_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

async function sha256Hex(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const h = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function rejectedRecord(file: File, code: string, reason: string, origin: UploadedFile["origin"], sha = ""): UploadedFile {
  return { id: uid(), name: file.name, size: file.size, mime: file.type || "application/octet-stream", sha256: sha, uploadedAt: new Date().toISOString(), origin, kind: null, kindConfidence: 0, outletId: null, status: "rejected", rejectCode: code, rejectReason: reason, warnings: [], rowCount: 0 };
}

export interface IngestOverrides { kindOverride?: FileKind | null; outletOverride?: OutletId | null }

export async function ingestOne(original: File, origin: UploadedFile["origin"], overrides: IngestOverrides = {}, replaceId?: string): Promise<boolean> {
  const st = () => useStore.getState();
  const qid = uid();
  st().setQueue((q) => [...q, { id: qid, name: original.name, stage: "classifying" }]);
  const setStage = (stage: "parsing" | "done" | "rejected", message?: string) => st().setQueue((q) => q.map((x) => (x.id === qid ? { ...x, stage, message } : x)));
  const reject = (code: string, reason: string, sha = "") => {
    const rec = rejectedRecord(original, code, reason, origin, sha);
    if (code === "UNRECOGNISED" || code === "PARSE_FAILED") void saveBlob(rec.id, original);
    st().addFile(rec);
    st().log("error", "upload", `${original.name}: ${reason}`, rec.id);
    setStage("rejected", reason);
    return false;
  };
  try {
    let file = original;
    if (file.size > MAX_BYTES) {
      if (file.type.startsWith("image/")) file = await downscaleImage(file, 3.5 * 1024 * 1024);
      if (file.size > MAX_BYTES) return reject("FILE_TOO_LARGE", "Max 4 MB per file (hosting limit). Split the file or export a single month.");
    }
    const sha = await sha256Hex(file);
    const dup = st().files.find((f) => f.sha256 === sha && f.status !== "rejected" && f.id !== replaceId);
    if (dup) return reject("DUPLICATE_FILE", `Already uploaded as '${dup.name}' on ${new Date(dup.uploadedAt).toLocaleString("en-IN")}.`, sha);
    const fileId = replaceId ?? uid();
    setStage("parsing");
    const res = await ingest(file, { fileId, kindOverride: overrides.kindOverride, outletOverride: overrides.outletOverride, forceLocal: st().settings.forceLocalExtraction });
    if (!res.ok) return reject(res.error.code, res.error.hint ? `${res.error.message} ${res.error.hint}` : res.error.message, sha);
    const { file: meta, dataset } = res.data;
    if (dataset.kind === "bank_statement") {
      const dupStmt = Object.values(st().datasets).find((d) => d.kind === "bank_statement" && d.fingerprint === dataset.fingerprint && d.fileId !== fileId);
      if (dupStmt) return reject("DUPLICATE_STATEMENT", "This bank statement has the same transactions as one already uploaded, so it was ignored.", sha);
    }
    const rec: UploadedFile = { ...meta, uploadedAt: new Date().toISOString(), origin };
    await saveBlob(fileId, file);
    st().addFile(rec, dataset);
    st().log(rec.status === "needs_review" ? "warn" : "info", "upload", `${rec.name}: ${rec.rowCount.toLocaleString("en-IN")} rows read as ${rec.kind?.replace(/_/g, " ")}${rec.extractionMode ? ` (${rec.extractionMode})` : ""}.`, rec.id);
    for (const w of rec.warnings) st().log("warn", "extract", `${rec.name}: ${w}`, rec.id);
    setStage("done");
    return true;
  } catch (e) {
    return reject("INTERNAL", e instanceof Error ? e.message : "Unexpected error while reading the file.");
  }
}

export async function ingestFiles(files: File[], origin: UploadedFile["origin"] = "user") {
  let anyOk = false;
  for (const f of files) anyOk = (await ingestOne(f, origin)) || anyOk;
  if (anyOk) await reconcile();
  setTimeout(() => useStore.getState().setQueue((q) => q.filter((x) => x.stage === "classifying" || x.stage === "parsing" || x.stage === "queued")), 6000);
  return anyOk;
}

export async function reconcile(): Promise<void> {
  const st = useStore.getState();
  if (st.reconRunning) return;
  const snapshot = st.datasets;
  const datasets: ParsedDataset[] = Object.values(snapshot);
  if (!datasets.length) {
    // nothing left to reconcile: clear stale results instead of leaving them on screen
    useStore.setState({ recon: null, exceptionStates: {}, reconStale: false });
    return;
  }
  st.setReconRunning(true);
  try {
    const payload = JSON.stringify({ datasets });
    let result;
    if (payload.length > 4_000_000) {
      const { runReconciliation } = await import("../engine/run");
      result = runReconciliation(datasets);
      st.log("warn", "reconcile", "Ran the reconciliation in your browser because the dataset is large.");
    } else {
      const res = await reconcileRemote(datasets);
      if (!res.ok) { st.log("error", "reconcile", `Reconciliation failed: ${res.error.message}`); return; }
      result = res.data;
    }
    const before = useStore.getState().exceptionStates;
    const next: Record<string, ExceptionState> = {};
    for (const e of result.exceptions) next[e.id] = before[e.id] ?? newState(e.defaultStatus);
    const cleared = Object.keys(before).filter((id) => !next[id] && before[id].status !== "open").length;
    useStore.setState({ exceptionStates: next });
    useStore.getState().setRecon(result);
    const high = result.exceptions.filter((e) => (e.severity === "critical" || e.severity === "high") && e.defaultStatus === "open").length;
    useStore.getState().log(high ? "warn" : "info", "reconcile", `Reconciliation complete: ${result.exceptions.length} exceptions (${high} high or critical).`);
    if (cleared) useStore.getState().log("info", "reconcile", `${cleared} previously handled exception(s) no longer apply and were cleared.`);
  } catch (e) {
    st.log("error", "reconcile", `Reconciliation failed: ${e instanceof Error ? e.message : "unknown error"}`);
  } finally {
    useStore.getState().setReconRunning(false);
  }
  // files changed while this run was in flight: results are already stale, so run again
  if (useStore.getState().datasets !== snapshot) await reconcile();
}

export async function loadSampleData(): Promise<void> {
  const st = useStore.getState();
  await st.reset();
  const files: File[] = [];
  for (const m of manifest.files.filter((f) => f.autoLoad)) {
    const res = await fetch(`/samples/${encodeURIComponent(m.name)}`);
    if (!res.ok) { useStore.getState().log("error", "system", `Could not fetch sample file ${m.name}`); continue; }
    files.push(new File([await res.blob()], m.name, { type: res.headers.get("content-type") ?? "" }));
  }
  await ingestFiles(files, "sample");
}
