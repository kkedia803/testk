"use client";
import { useState } from "react";
import { DataTable, type Col } from "@/components/data/DataTable";
import { Badge, Button, Card, EmptyState, PageHeader, Select } from "@/components/ui";
import { useStore } from "@/lib/client/store";
import type { ActivityEvent } from "@/lib/domain/types";

export default function ActivityPage() {
  const activity = useStore((s) => s.activity);
  const markAll = useStore((s) => s.markAllRead);
  const [level, setLevel] = useState("");
  const [cat, setCat] = useState("");
  const rows = activity.filter((a) => (!level || a.level === level) && (!cat || a.category === cat));
  const cols: Col<ActivityEvent>[] = [
    { key: "t", header: "Time", cell: (a) => <span className="text-xs text-slate-600">{new Date(a.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>, sort: (a) => a.at },
    { key: "l", header: "Level", cell: (a) => <Badge tone={a.level === "error" ? "rose" : a.level === "warn" ? "amber" : "slate"}>{a.level}</Badge> },
    { key: "c", header: "Category", cell: (a) => <span className="text-xs capitalize text-slate-600">{a.category}</span> },
    { key: "m", header: "Message", cell: (a) => <span className={a.read ? "text-slate-600" : "font-medium text-slate-900"}>{a.message}</span> },
  ];
  return (
    <>
      <PageHeader title="Activity & alerts" subtitle="Uploads, extraction warnings, reconciliation runs, workflow changes and errors." actions={<Button variant="outline" onClick={() => markAll()}>Mark all read</Button>} />
      <div className="mb-4 flex gap-2"><Select value={level} onChange={(e) => setLevel(e.target.value)}><option value="">All levels</option><option value="error">Errors</option><option value="warn">Warnings</option><option value="info">Info</option></Select>
        <Select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{["upload", "parse", "extract", "reconcile", "workflow", "system"].map((c) => <option key={c} value={c}>{c}</option>)}</Select></div>
      <Card><DataTable rows={rows} cols={cols} rowKey={(a) => a.id} pageSize={30} initialSort={{ key: "t", dir: "desc" }} empty={<EmptyState title="No activity yet" body="Upload files or load the sample data to see events here." />} /></Card>
    </>
  );
}
