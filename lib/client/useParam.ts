"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** String query-param state that survives refresh and can be shared as a link. */
export function useParam(key: string, fallback = ""): [string, (v: string) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const value = sp.get(key) ?? fallback;
  const setValue = useCallback((v: string) => {
    const q = new URLSearchParams(sp.toString());
    if (!v || v === fallback) q.delete(key); else q.set(key, v);
    const s = q.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  }, [sp, router, path, key, fallback]);
  return [value, setValue];
}
