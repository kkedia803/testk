"use client";
import { Database } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "../ui";
import { loadSampleData } from "@/lib/client/pipeline";
import { useStore } from "@/lib/client/store";
import { toast } from "@/lib/client/toast";

export function LoadSampleButton({ variant = "primary", size = "md", label = "Load sample data" }: { variant?: "primary" | "outline"; size?: "sm" | "md" | "lg"; label?: string }) {
  const hasData = useStore((s) => s.files.length > 0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      await loadSampleData();
      toast("success", "Sample data loaded and reconciled.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant={variant} size={size} loading={busy} onClick={() => (hasData ? setConfirm(true) : void run())}>{!busy && <Database className="h-4 w-4" />}{busy ? "Loading and reconciling…" : label}</Button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Replace workspace with sample data?" footer={<><Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button><Button onClick={() => void run()}>Replace</Button></>}>
        Your current uploads, results and comments in this browser will be cleared and replaced by the bundled October 2026 sample files (15 files, two outlets).
      </Modal>
    </>
  );
}
