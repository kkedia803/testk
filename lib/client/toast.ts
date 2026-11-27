"use client";
import { create } from "zustand";

export interface Toast { id: number; tone: "info" | "warn" | "error" | "success"; text: string }
let n = 0;
export const useToasts = create<{ items: Toast[]; push: (tone: Toast["tone"], text: string) => void; dismiss: (id: number) => void }>((set) => ({
  items: [],
  push: (tone, text) => {
    const id = ++n;
    set((s) => ({ items: [...s.items.slice(-3), { id, tone, text }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== id) })), 5500);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
export const toast = (tone: Toast["tone"], text: string) => useToasts.getState().push(tone, text);
