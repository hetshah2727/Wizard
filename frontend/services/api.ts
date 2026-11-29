import type { Annotation, PublicConfig, Report, ReportList, ReportStats } from "@/lib/types";

export const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000").replace(/\/$/, "");

// ---------------------------------------------------------------- access token (deployed Wizard)
// When the app and backend are on different sites (e.g. Vercel + Hugging Face), browsers don't send
// the login cookie, so the token from login is kept here and attached to every request, WebSocket,
// image and audio URL. Local use has no password and no token.
const TOKEN_KEY = "wizard.token";

export function getToken(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked: the cookie still works when app and backend share an address */
  }
}

function withToken(url: string): string {
  const token = getToken();
  return token ? `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}` : url;
}

export function wsUrl(path = "/ws/agent"): string {
  // BACKEND_URL may be relative (e.g. "/Jarvis" behind a reverse proxy); resolve it against the page origin.
  const base = BACKEND_URL.startsWith("http") ? BACKEND_URL : `${window.location.origin}${BACKEND_URL}`;
  return withToken(base.replace(/^http/, "ws") + path);
}

/** Turn a backend-relative URL ("/api/reports/..") into an absolute one (with the access token, if any). */
export function assetUrl(path: string): string {
  if (path.startsWith("blob:") || path.startsWith("data:")) return path;
  if (path.startsWith("http")) return path.startsWith(BACKEND_URL) ? withToken(path) : path;
  return withToken(`${BACKEND_URL}${path}`);
}

export function downloadUrl(path: string): string {
  const u = assetUrl(path);
  return u + (u.includes("?") ? "&" : "?") + "download=1";
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** A deployed Wizard is password protected: send the user to the login page (once) and come back after. */
function goToLogin() {
  if (typeof window === "undefined" || window.location.pathname.startsWith(`${BASE_PATH}/login`)) return;
  const next = window.location.pathname + window.location.search;
  window.location.assign(`${BASE_PATH}/login?next=${encodeURIComponent(next)}`);
}

async function request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? 30_000);
  let res: Response;
  try {
    // No credentials: "include": on another site (e.g. Vercel + Hugging Face) the token header does the
    // job, and HF's proxy answers CORS preflights without Access-Control-Allow-Credentials, so browsers
    // would block every credentialed request. The default ("same-origin") still sends the login cookie
    // when the app and backend share one address.
    const token = getToken();
    const headers = new Headers(init?.headers);
    if (token) headers.set("X-Wizard-Token", token);
    res = await fetch(`${BACKEND_URL}${path}`, { ...init, headers, signal: controller.signal });
  } catch (err) {
    const msg = (err as Error).name === "AbortError" ? "Request timed out" : "Backend unreachable";
    throw new ApiError(`${msg} (${BACKEND_URL})`, 0);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* not json */
    }
    if (res.status === 401 && detail === "Login required") {
      setToken(null); // expired or changed password
      goToLogin();
    }
    throw new ApiError(detail || `HTTP ${res.status}`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export type AnnotationPayload = Omit<Annotation, "id">;

export const api = {
  authStatus: () => request<{ required: boolean; authenticated: boolean }>("/api/auth/status"),
  login: async (password: string) => {
    const r = await request<{ ok: boolean; token?: string }>("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setToken(r.token ?? null);
    return r;
  },
  logout: async () => {
    setToken(null);
    return request<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
  },
  health: () => request<Record<string, unknown>>("/api/health"),
  config: () => request<PublicConfig>("/api/config"),
  stats: () => request<ReportStats>("/api/reports/stats"),
  listReports: (params: { status?: "saved" | "draft" | "all"; q?: string; limit?: number; offset?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.q) qs.set("q", params.q);
    qs.set("limit", String(params.limit ?? 20));
    qs.set("offset", String(params.offset ?? 0));
    return request<ReportList>(`/api/reports?${qs}`);
  },
  getReport: (id: string) => request<Report>(`/api/reports/${encodeURIComponent(id)}`),
  updateReport: (
    id: string,
    body: { title?: string; requested_change?: string; annotations?: AnnotationPayload[]; status?: "draft" | "saved" },
  ) =>
    request<Report>(`/api/reports/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  deleteReport: (id: string) => request<void>(`/api/reports/${encodeURIComponent(id)}`, { method: "DELETE" }),
  uploadScreenshot: (
    sessionId: string,
    requestId: string,
    blob: Blob,
    cursor?: { x: number; y: number } | null,
  ) => {
    const form = new FormData();
    form.append("request_id", requestId);
    form.append("image", blob, "screenshot.png");
    if (cursor) {
      form.append("cursor_x", String(cursor.x));
      form.append("cursor_y", String(cursor.y));
    }
    return request<{ accepted: boolean; width: number; height: number }>(
      `/api/agent/sessions/${encodeURIComponent(sessionId)}/screenshots`,
      { method: "POST", body: form, timeoutMs: 60_000 },
    );
  },
};

export function stripAnnotation(a: Annotation): AnnotationPayload {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, ...rest } = a;
  return {
    ...rest,
    x1: Math.round(rest.x1),
    y1: Math.round(rest.y1),
    x2: Math.round(rest.x2),
    y2: Math.round(rest.y2),
  };
}
