"use client";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button, cn } from "../ui";

export interface Col<T> { key: string; header: ReactNode; cell: (r: T) => ReactNode; sort?: (r: T) => number | string; className?: string; align?: "right" | "left" }

export function DataTable<T>({ rows, cols, rowKey, pageSize = 25, onRowClick, empty, initialSort, dense }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; pageSize?: number; onRowClick?: (r: T) => void; empty?: ReactNode; initialSort?: { key: string; dir: "asc" | "desc" }; dense?: boolean;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = cols.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const f = col.sort;
    return [...rows].sort((a, b) => { const x = f(a), y = f(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return sort.dir === "asc" ? c : -c; });
  }, [rows, sort, cols]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const view = sorted.slice(cur * pageSize, cur * pageSize + pageSize);
  if (!rows.length && empty) return <>{empty}</>;
  return (
    <div>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              {cols.map((c) => (
                <th key={c.key} className={cn("whitespace-nowrap px-3 py-2.5 font-medium", c.align === "right" && "text-right", c.sort && "cursor-pointer select-none hover:text-slate-800")}
                  onClick={() => c.sort && setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: "desc" }))}>
                  <span className="inline-flex items-center gap-1">{c.header}{sort?.key === c.key && (sort.dir === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {view.map((r) => (
              <tr key={rowKey(r)} onClick={() => onRowClick?.(r)} className={cn("bg-white", onRowClick && "cursor-pointer hover:bg-indigo-50/40")}>
                {cols.map((c) => <td key={c.key} className={cn(dense ? "px-3 py-1.5" : "px-3 py-2.5", "align-middle", c.align === "right" && "text-right", c.className)}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          <span>{cur * pageSize + 1}–{Math.min(sorted.length, cur * pageSize + pageSize)} of {sorted.length.toLocaleString("en-IN")}</span>
          <div className="flex gap-2"><Button size="sm" variant="outline" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</Button></div>
        </div>
      )}
    </div>
  );
}
