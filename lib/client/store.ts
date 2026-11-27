"use client";
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";
import { del, get, set, clear, keys } from "idb-keyval";
import type { ActivityEvent, Exception, ExceptionState, OutletKey, ParsedDataset, ReconcileResult, UploadedFile, VendorInvoice } from "../domain/types";
import { newState } from "../exceptions/workflow";

/**
 * IndexedDB persistence without JSON.stringify: the workspace holds a few MB of parsed data, so values are stored
 * with structured clone and writes are debounced (flushed when the tab is hidden) to keep the UI responsive.
 */
function createIdbStorage<S>(): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!pending) return;
    const { name, value } = pending;
    pending = null;
    void set(name, value);
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  }
  return {
    getItem: async (name) => (await get<StorageValue<S>>(name)) ?? null,
    setItem: (name, value) => { pending = { name, value }; if (!timer) timer = setTimeout(flush, 150); },
    removeItem: async (name) => { pending = null; await del(name); },
  };
}

export interface QueueItem { id: string; name: string; stage: "queued" | "classifying" | "parsing" | "done" | "rejected"; message?: string }

export interface WorkspaceState {
  files: UploadedFile[];
  datasets: Record<string, ParsedDataset>;
  recon: ReconcileResult | null;
  reconStale: boolean;
  reconRunning: boolean;
  exceptionStates: Record<string, ExceptionState>;
  activity: ActivityEvent[];
  settings: { forceLocalExtraction: boolean; analystName: string };
  outletFilter: OutletKey | "ALL";
  queue: QueueItem[];
  // actions
  setQueue: (fn: (q: QueueItem[]) => QueueItem[]) => void;
  addFile: (f: UploadedFile, ds?: ParsedDataset) => void;
  updateFile: (id: string, patch: Partial<UploadedFile>) => void;
  removeFile: (id: string) => void;
  setRecon: (r: ReconcileResult) => void;
  setReconRunning: (b: boolean) => void;
  setReconStale: (b: boolean) => void;
  log: (level: ActivityEvent["level"], category: ActivityEvent["category"], message: string, fileId?: string) => void;
  markAllRead: () => void;
  setExceptionState: (id: string, st: ExceptionState) => void;
  updateVendorLines: (fileId: string, lines: VendorInvoice[], reviewed?: boolean) => void;
  setSettings: (p: Partial<WorkspaceState["settings"]>) => void;
  setOutletFilter: (o: OutletKey | "ALL") => void;
  reset: () => Promise<void>;
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const useStore = create<WorkspaceState>()(
  persist(
    (set_, get_) => ({
      files: [], datasets: {}, recon: null, reconStale: false, reconRunning: false, exceptionStates: {}, activity: [],
      settings: { forceLocalExtraction: false, analystName: "Analyst" }, outletFilter: "ALL", queue: [],
      setQueue: (fn) => set_((s) => ({ queue: fn(s.queue) })),
      addFile: (f, ds) => set_((s) => ({ files: [f, ...s.files.filter((x) => x.id !== f.id)], datasets: ds ? { ...s.datasets, [f.id]: ds } : s.datasets, reconStale: s.reconStale || !!ds })),
      updateFile: (id, patch) => set_((s) => ({ files: s.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
      removeFile: (id) => set_((s) => { const d = { ...s.datasets }; delete d[id]; void del(`blob:${id}`); return { files: s.files.filter((f) => f.id !== id), datasets: d, reconStale: true }; }),
      setRecon: (r) => set_(() => ({ recon: r, reconStale: false })),
      setReconRunning: (b) => set_(() => ({ reconRunning: b })),
      setReconStale: (b) => set_(() => ({ reconStale: b })),
      log: (level, category, message, fileId) => set_((s) => ({ activity: [{ id: uid(), at: new Date().toISOString(), level, category, message, fileId, read: false }, ...s.activity].slice(0, 500) })),
      markAllRead: () => set_((s) => ({ activity: s.activity.map((a) => ({ ...a, read: true })) })),
      setExceptionState: (id, st) => set_((s) => ({ exceptionStates: { ...s.exceptionStates, [id]: st } })),
      updateVendorLines: (fileId, lines, reviewed) => set_((s) => {
        const d = s.datasets[fileId];
        if (!d || d.kind !== "vendor_statement") return {};
        const next: ParsedDataset = { ...d, lines, extraction: { ...d.extraction, reviewed: reviewed ?? d.extraction.reviewed } };
        const low = lines.filter((l) => l.confidence < 0.6 && !l.edited).length;
        return {
          datasets: { ...s.datasets, [fileId]: next }, reconStale: true,
          files: s.files.map((f) => (f.id === fileId ? { ...f, rowCount: lines.length, status: low === 0 || reviewed ? "parsed" : "needs_review" } : f)),
        };
      }),
      setSettings: (p) => set_((s) => ({ settings: { ...s.settings, ...p } })),
      setOutletFilter: (o) => set_(() => ({ outletFilter: o })),
      reset: async () => {
        const ks = await keys();
        await Promise.all(ks.map((k) => del(k)));
        await clear();
        set_({ files: [], datasets: {}, recon: null, reconStale: false, reconRunning: false, exceptionStates: {}, activity: [], queue: [], outletFilter: "ALL" });
        get_().log("info", "system", "Workspace was reset.");
      },
    }),
    {
      name: "maitri-workspace-v1",
      storage: createIdbStorage<Partial<WorkspaceState>>(),
      partialize: (s) => ({ files: s.files, datasets: s.datasets, recon: s.recon, reconStale: s.reconStale, exceptionStates: s.exceptionStates, activity: s.activity, settings: s.settings, outletFilter: s.outletFilter }),
      version: 1,
    },
  ),
);

export function useHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useStore.persist.onFinishHydration(cb),
    () => useStore.persist.hasHydrated(),
    () => false,
  );
}

export const blobKey = (id: string) => `blob:${id}`;
export async function saveBlob(id: string, blob: Blob) { await set(blobKey(id), blob); }
export async function loadBlob(id: string): Promise<Blob | undefined> { return get<Blob>(blobKey(id)); }

export { newState };
export type { Exception };
