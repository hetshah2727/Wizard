"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BrandMark } from "@/components/AppHeader";
import { Alert, Lock } from "@/components/icons";
import { api } from "@/services/api";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** Only same-app paths: never bounce to another site after login. */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith(`${BASE}/login`)) return `${BASE}/dashboard`;
  return raw;
}

function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // no password on this server, or already signed in: straight to the app
  useEffect(() => {
    api.authStatus().then(
      (s) => {
        if (!s.required || s.authenticated) window.location.replace(next);
      },
      () => undefined,
    );
  }, [next]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // read the field itself: a password manager can fill it before React sees any typing
    const value = inputRef.current?.value ?? password;
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.login(value);
      window.location.replace(next); // full load, so the agent starts fresh with the new cookie
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(status === 401 ? "That password isn’t right. Try again." : "Can’t reach Wizard right now. Try again in a moment.");
      setBusy(false);
      setPassword("");
      if (inputRef.current) inputRef.current.value = "";
      inputRef.current?.focus();
    }
  };

  return (
    <div className="page-enter grid min-h-[60vh] place-items-center">
      <form onSubmit={submit} className="card w-full max-w-sm p-6 sm:p-8" aria-labelledby="login-title">
        <div className="flex items-center gap-3">
          <BrandMark size={40} />
          <div>
            <p className="text-eyebrow">Private workspace</p>
            <h1 id="login-title" className="text-title">
              Sign in to Wizard
            </h1>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">Enter the access password for this Wizard.</p>

        <label htmlFor="password" className="label mt-5 block">
          Password
        </label>
        <div className="relative mt-1.5">
          <Lock size={14} className="pointer-events-none absolute top-1/2 left-4 z-10 -translate-y-1/2 text-faint" />
          <input
            ref={inputRef}
            id="password"
            type="password"
            className="input pl-10"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? "login-error" : undefined}
          />
        </div>
        {error ? (
          <p id="login-error" role="alert" className="fade-up mt-3 flex items-center gap-2 rounded-2xl bg-danger-soft px-3 py-2 text-[13px] text-fg">
            <Alert size={14} className="shrink-0 text-danger" /> {error}
          </p>
        ) : null}
        <button type="submit" className="btn-primary mt-5 w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
