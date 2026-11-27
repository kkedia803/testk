"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui";
import { useStore } from "@/lib/client/store";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const log = useStore((s) => s.log);
  const resetWs = useStore((s) => s.reset);
  useEffect(() => { log("error", "system", `Unexpected error: ${error.message}`); }, [error, log]);
  return (
    <div className="mx-auto mt-20 max-w-md rounded-xl border border-rose-200 bg-white p-6 text-center shadow-sm">
      <h2 className="text-lg font-semibold">Something went wrong</h2>
      <p className="mt-2 text-sm text-slate-600">{error.message}</p>
      <div className="mt-5 flex justify-center gap-2"><Button onClick={reset}>Reload</Button><Button variant="outline" onClick={() => void resetWs().then(reset)}>Reset workspace</Button></div>
    </div>
  );
}
