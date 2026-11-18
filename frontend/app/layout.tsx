import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AgentProvider } from "@/context/AgentContext";
import AppHeader from "@/components/AppHeader";
import FloatingIndicator from "@/components/FloatingIndicator";
import InsecureBanner from "@/components/InsecureBanner";
import Toasts from "@/components/Toasts";

// Self-hosted at build time by next/font (no runtime request to Google).
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Jarvis · Voice bug reports",
  description: "Describe a UI bug out loud and get an annotated screenshot and a structured report.",
  other: { "vva-app": "1" }, // tells the overlay extension not to dock on the agent app itself
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: extensions such as Grammarly inject attributes into <html>/<body>
    // before React hydrates; this only ignores attribute diffs on these two elements.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased" suppressHydrationWarning>
        <AgentProvider>
          <AppHeader />
          <InsecureBanner />
          <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
          <Toasts />
          <FloatingIndicator />
        </AgentProvider>
      </body>
    </html>
  );
}
