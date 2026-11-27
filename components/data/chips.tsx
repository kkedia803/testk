"use client";
import { Badge } from "../ui";
import { formatINR, formatINRCompact } from "@/lib/domain/format";
import type { ExceptionStatus, RecordStatus, Severity, SourceKind } from "@/lib/domain/types";

export function Money({ p, compact, className, signed }: { p: number; compact?: boolean; className?: string; signed?: boolean }) {
  const s = compact ? formatINRCompact(p) : formatINR(p);
  return <span className={`tabular whitespace-nowrap ${className ?? ""}`}>{signed && p > 0 ? "+" : ""}{s}</span>;
}

const SEV: Record<Severity, { tone: string; label: string }> = {
  critical: { tone: "rose", label: "Critical" }, high: { tone: "orange", label: "High" }, medium: { tone: "amber", label: "Medium" }, low: { tone: "sky", label: "Low" }, info: { tone: "slate", label: "Info" },
};
export const SeverityBadge = ({ s }: { s: Severity }) => <Badge tone={SEV[s].tone}>{SEV[s].label}</Badge>;

const ST: Record<ExceptionStatus, { tone: string; label: string }> = {
  open: { tone: "rose", label: "Open" }, in_review: { tone: "indigo", label: "In review" }, escalated: { tone: "orange", label: "Escalated" }, resolved: { tone: "emerald", label: "Resolved" }, expected: { tone: "slate", label: "Expected" },
};
export const StatusChip = ({ s }: { s: ExceptionStatus }) => <Badge tone={ST[s].tone}>{ST[s].label}</Badge>;

export const RecordStatusChip = ({ s }: { s: RecordStatus }) => (
  <Badge tone={s === "matched" ? "emerald" : s === "mismatched" ? "amber" : "rose"}>{s === "matched" ? "Matched" : s === "mismatched" ? "Mismatched" : "Unmatched"}</Badge>
);

export const SOURCE_LABEL: Record<SourceKind, string> = { tally: "Tally", vendor: "Vendor statement", swiggy: "Swiggy", zomato: "Zomato", bank: "Bank", gstr2b: "GSTR-2B" };
const SRC_TONE: Record<SourceKind, string> = { tally: "indigo", vendor: "sky", swiggy: "orange", zomato: "rose", bank: "emerald", gstr2b: "amber" };
export const SourceTag = ({ s }: { s: SourceKind }) => <Badge tone={SRC_TONE[s]}>{SOURCE_LABEL[s]}</Badge>;

export function ConfidenceBadge({ c }: { c: number }) {
  const tone = c >= 0.85 ? "emerald" : c >= 0.6 ? "amber" : "rose";
  return <Badge tone={tone}>{Math.round(c * 100)}%</Badge>;
}

export const OUTLET_NAME: Record<string, string> = { KOR: "Koramangala", IND: "Indiranagar", COMPANY: "Company" };
export const OutletTag = ({ o }: { o: string }) => <Badge tone={o === "KOR" ? "indigo" : o === "IND" ? "emerald" : "slate"}>{OUTLET_NAME[o] ?? o}</Badge>;
