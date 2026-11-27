"use client";
import clsx from "clsx";
import { Activity, AlertTriangle, BellRing, BookCheck, Database, FileSearch, GitCompare, LayoutDashboard, Menu, RefreshCw, RotateCcw, Sparkles, Store, UploadCloud, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Badge, Button, Modal, Select, Skeleton } from "../ui";
import { getConfig, type AppConfig } from "@/lib/client/api";
import { reconcile } from "@/lib/client/pipeline";
import { useExceptions } from "@/lib/client/selectors";
import { useHydrated, useStore } from "@/lib/client/store";
import { toast, useToasts } from "@/lib/client/toast";
import { fmtDateShort } from "@/lib/domain/dates";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/upload", label: "Upload", icon: UploadCloud },
  { href: "/extraction", label: "Extraction review", icon: FileSearch, badge: "review" },
  { href: "/reconciliations", label: "Reconciliations", icon: GitCompare },
  { href: "/exceptions", label: "Exceptions", icon: AlertTriangle, badge: "open" },
  { href: "/outlets", label: "Outlets", icon: Store },
  { href: "/rules", label: "Finance rules", icon: BookCheck },
  { href: "/samples", label: "Sample data", icon: Database },
  { href: "/activity", label: "Activity", icon: Activity },
];

let cfgCache: AppConfig | null = null;
export function useConfig(): AppConfig | null {
  const [cfg, setCfg] = useState<AppConfig | null>(cfgCache);
  useEffect(() => {
    if (cfgCache) return;
    void getConfig().then((r) => { if (r.ok) { cfgCache = r.data; setCfg(r.data); } });
  }, []);
  return cfg;
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  const files = useStore((s) => s.files);
  const { live } = useExceptions("ALL");
  const review = files.filter((f) => f.status === "needs_review").length;
  return (
    <nav className="flex flex-col gap-0.5 px-3">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        const count = n.badge === "review" ? review : n.badge === "open" ? live.filter((e) => e.defaultStatus === "open").length : 0;
        return (
          <Link key={n.href} href={n.href} onClick={onNavigate} className={clsx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors", active ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}>
            <n.icon className="h-4 w-4" />
            <span className="flex-1">{n.label}</span>
            {count > 0 && <span className={clsx("rounded-full px-1.5 text-[11px] font-semibold", active ? "bg-white/25 text-white" : n.badge === "review" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-700")}>{count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function AlertBell() {
  const activity = useStore((s) => s.activity);
  const markAll = useStore((s) => s.markAllRead);
  const [open, setOpen] = useState(false);
  const unread = activity.filter((a) => !a.read && a.level !== "info").length;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="Alerts" className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100">
        <BellRing className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-96 max-w-[90vw] rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5"><span className="text-sm font-semibold">Alerts & activity</span><button className="text-xs text-indigo-600" onClick={() => markAll()}>Mark all read</button></div>
            <ul className="max-h-80 divide-y divide-slate-100 overflow-auto">
              {activity.slice(0, 10).map((a) => (
                <li key={a.id} className="flex gap-2 px-4 py-2.5 text-xs">
                  <span className={clsx("mt-1 h-2 w-2 shrink-0 rounded-full", a.level === "error" ? "bg-rose-500" : a.level === "warn" ? "bg-amber-500" : "bg-slate-300")} />
                  <div><p className="text-slate-800">{a.message}</p><p className="mt-0.5 text-slate-400">{new Date(a.at).toLocaleTimeString("en-IN")}</p></div>
                </li>
              ))}
              {!activity.length && <li className="px-4 py-6 text-center text-xs text-slate-500">No alerts yet.</li>}
            </ul>
            <Link href="/activity" onClick={() => setOpen(false)} className="block border-t border-slate-100 px-4 py-2 text-center text-xs font-medium text-indigo-600">View all activity</Link>
          </div>
        </>
      )}
    </div>
  );
}

function ToastHost() {
  const items = useToasts((s) => s.items);
  const dismiss = useToasts((s) => s.dismiss);
  const latest = useStore((s) => s.activity[0]);
  useEffect(() => {
    if (latest && !latest.read && (latest.level === "error" || latest.level === "warn") && Date.now() - new Date(latest.at).getTime() < 2000) toast(latest.level === "error" ? "error" : "warn", latest.message);
  }, [latest?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-96 max-w-[92vw] flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} className={clsx("pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg", t.tone === "error" ? "border-rose-200 bg-rose-50 text-rose-900" : t.tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : t.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-white text-slate-800")}>
          <p className="flex-1">{t.text}</p><button onClick={() => dismiss(t.id)} aria-label="Dismiss"><X className="h-4 w-4 opacity-60" /></button>
        </div>
      ))}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const cfg = useConfig();
  const outlet = useStore((s) => s.outletFilter);
  const setOutlet = useStore((s) => s.setOutletFilter);
  const running = useStore((s) => s.reconRunning);
  const stale = useStore((s) => s.reconStale);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const reset = useStore((s) => s.reset);
  const [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-6 py-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white"><Sparkles className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold leading-tight text-slate-900">Maitri Tech</p><p className="text-[11px] leading-tight text-slate-500">AI reconciliation for Tally</p></div>
        </div>
        <Nav />
        <div className="mt-auto p-4 text-[11px] leading-relaxed text-slate-400">Demo build. Synthetic data, simulated aggregator formats.</div>
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobile(false)} />
          <div className="absolute left-0 top-0 h-full w-72 bg-white py-5 shadow-xl"><div className="mb-4 flex items-center justify-between px-6"><span className="font-bold">Maitri Tech</span><button onClick={() => setMobile(false)} aria-label="Close menu"><X className="h-5 w-5" /></button></div><Nav onNavigate={() => setMobile(false)} /></div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900">Demo build: sample data is synthetic; Swiggy and Zomato column formats are simulated; tax rates are configurable.</div>
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur lg:px-8">
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <div className="hidden min-w-0 sm:block"><p className="truncate text-sm font-semibold text-slate-900">{cfg?.entity.name ?? "Saffron Spoon Hospitality Pvt Ltd"}</p><p className="text-xs text-slate-500">GSTIN {cfg?.entity.gstin ?? "…"}</p></div>
          <Badge tone="indigo" className="ml-1">Oct 2026</Badge>
          <div className="ml-auto flex items-center gap-2">
            <Select value={outlet} onChange={(e) => setOutlet(e.target.value as typeof outlet)} aria-label="Outlet filter" className="py-1.5">
              <option value="ALL">All outlets</option><option value="KOR">Koramangala</option><option value="IND">Indiranagar</option><option value="COMPANY">Company-level</option>
            </Select>
            <Button variant={stale ? "primary" : "outline"} size="sm" loading={running} onClick={() => void reconcile()} className="relative">
              {!running && <RefreshCw className="h-4 w-4" />}Run reconciliation{stale && !running && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-white pulse-dot" />}
            </Button>
            <AlertBell />
            <div className="relative">
              <button onClick={() => setMenu((m) => !m)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <span className={clsx("mr-1.5 inline-block h-2 w-2 rounded-full", cfg?.aiAvailable && !settings.forceLocalExtraction ? "bg-emerald-500" : "bg-slate-400")} />
                {cfg?.aiAvailable && !settings.forceLocalExtraction ? "AI on" : "AI off"}
              </button>
              {menu && (<>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xl">
                  <p className="font-semibold text-slate-900">Workspace</p>
                  <p className="mt-2 text-xs text-slate-600">{cfg?.aiAvailable ? `AI extraction: available (${cfg.model}).` : "AI extraction: off. Local parsing is used; the sample photo uses a pre-recorded demo extraction. Set ANTHROPIC_API_KEY to enable AI."}</p>
                  {cfg?.aiAvailable && <label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={settings.forceLocalExtraction} onChange={(e) => setSettings({ forceLocalExtraction: e.target.checked })} />Force local extraction</label>}
                  <label className="mt-3 block text-xs text-slate-600">Your name (used in comments)<input value={settings.analystName} onChange={(e) => setSettings({ analystName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" /></label>
                  <Button variant="outline" size="sm" className="mt-4 w-full" onClick={() => { setMenu(false); setConfirmReset(true); }}><RotateCcw className="h-4 w-4" />Reset workspace</Button>
                </div></>)}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8">
          {hydrated ? children : <div className="space-y-4"><Skeleton className="h-10 w-72" /><div className="grid grid-cols-4 gap-4"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div><Skeleton className="h-72" /></div>}
        </main>
      </div>
      <ToastHost />
      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset workspace?" footer={<><Button variant="outline" onClick={() => setConfirmReset(false)}>Cancel</Button><Button variant="danger" onClick={() => { void reset(); setConfirmReset(false); toast("info", "Workspace reset."); }}>Reset</Button></>}>
        This deletes all uploaded files, parsed data, reconciliation results and analyst comments stored in this browser.
      </Modal>
    </div>
  );
}
export { fmtDateShort };
