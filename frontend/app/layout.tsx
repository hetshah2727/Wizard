import type { Metadata } from "next";
import "./globals.css";
import { AgentProvider } from "@/context/AgentContext";
import AppHeader from "@/components/AppHeader";
import FloatingIndicator from "@/components/FloatingIndicator";
import Toasts from "@/components/Toasts";

export const metadata: Metadata = {
  title: "Voice-to-Visual Agent",
  description: "Speak a bug, get an annotated screenshot and a structured report.",
  other: { "vva-app": "1" }, // tells the overlay extension not to dock on the agent app itself
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: extensions such as Grammarly inject attributes into <html>/<body>
    // before React hydrates; this only ignores attribute diffs on these two elements.
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased" suppressHydrationWarning>
        <AgentProvider>
          <AppHeader />
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
          <Toasts />
          <FloatingIndicator />
        </AgentProvider>
      </body>
    </html>
  );
}
