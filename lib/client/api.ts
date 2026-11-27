import type { FileKind, OutletId, ParsedDataset, ReconcileResult, UploadedFile } from "../domain/types";

export interface ApiError { code: string; message: string; hint?: string }
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

async function call<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, init);
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("json")) return { ok: false, error: { code: "INTERNAL", message: `Unexpected response (${res.status}).` } };
    return (await res.json()) as ApiResult<T>;
  } catch {
    return { ok: false, error: { code: "NETWORK", message: "Could not reach the server.", hint: "Check your connection and retry." } };
  }
}

export interface AppConfig {
  aiAvailable: boolean; model: string; period: string; asOf: string;
  entity: { name: string; city: string; gstin: string; bank: string };
  outlets: { id: OutletId; name: string; short: string; swiggyRestId: string; zomatoResId: string }[];
  rulesConfig: Record<string, unknown>; tax: Record<string, string>; limits: { maxUploadBytes: number };
}

export const getConfig = () => call<AppConfig>("/api/config");

export interface IngestOpts { fileId: string; kindOverride?: FileKind | null; outletOverride?: OutletId | null; forceLocal?: boolean }
export type IngestData = { file: Pick<UploadedFile, "id" | "name" | "size" | "mime" | "sha256" | "kind" | "kindConfidence" | "outletId" | "status" | "warnings" | "rowCount" | "extractionMode">; dataset: ParsedDataset };

export function ingest(file: File, opts: IngestOpts) {
  const fd = new FormData();
  fd.set("file", file);
  fd.set("fileId", opts.fileId);
  if (opts.kindOverride) fd.set("kindOverride", opts.kindOverride);
  if (opts.outletOverride) fd.set("outletOverride", opts.outletOverride);
  if (opts.forceLocal) fd.set("forceLocal", "true");
  return call<IngestData>("/api/ingest", { method: "POST", body: fd });
}

export const reconcileRemote = (datasets: ParsedDataset[]) =>
  call<ReconcileResult>("/api/reconcile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ datasets }) });

export async function downloadExceptionsCsv(exceptions: unknown[], states: Record<string, unknown>): Promise<boolean> {
  const res = await fetch("/api/exceptions/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ exceptions, states }) });
  if (!res.ok) return false;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "exceptions_oct2026.csv"; a.click();
  URL.revokeObjectURL(url);
  return true;
}
