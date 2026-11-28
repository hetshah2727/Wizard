import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AgentProvider } from "@/context/AgentContext";
import AppHeader from "@/components/AppHeader";
import FloatingIndicator from "@/components/FloatingIndicator";
import FluidBackdrop from "@/components/FluidBackdrop";
import InsecureBanner from "@/components/InsecureBanner";
import Toasts from "@/components/Toasts";

// Self-hosted at build time by next/font (no runtime request to Google).
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Jarvis · Voice bug reports",
  description: "Describe a UI bug out loud and get an annotated screenshot and a structured report.",
  other: { "vva-app": "1" }, // tells the overlay extension not to dock on the agent app itself
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e8e8ec" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0c12" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: extensions such as Grammarly inject attributes into <html>/<body>
    // before React hydrates; this only ignores attribute diffs on these two elements.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased" suppressHydrationWarning>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink-fg"
        >
          Skip to content
        </a>
        <FluidBackdrop />
        <AgentProvider>
          <AppHeader />
          <InsecureBanner />
          <main id="main" className="mx-auto max-w-6xl px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
            {children}
          </main>
          <Toasts />
          <FloatingIndicator />
        </AgentProvider>
      </body>
    </html>
  );
}
