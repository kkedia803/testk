import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "Maitri Tech – AI reconciliation for Tally",
  description: "Demo: reconcile Tally books against vendor statements, Swiggy and Zomato payouts, bank statements and GST data.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><AppShell>{children}</AppShell></body>
    </html>
  );
}
