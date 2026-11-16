import type { ClientEvent, ServerEvent } from "@/lib/types";
import { wsUrl } from "./api";

export type SocketStatus = "disconnected" | "connecting" | "connected" | "reconnecting";

interface Handlers {
  onEvent: (e: ServerEvent) => void;
  onStatus: (s: SocketStatus) => void;
  onOpen?: () => void;
}

/**
 * Typed WebSocket client for /ws/agent with automatic reconnection.
 * Text frames: JSON events. Binary frames: 16 kHz mono PCM16 audio.
 */
export class AgentSocket {
  private ws: WebSocket | null = null;
  private manualClose = false;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private handlers: Handlers) {}

  connect(): void {
    this.manualClose = false;
    this.open();
  }

  private open(): void {
    this.handlers.onStatus(this.retries ? "reconnecting" : "connecting");
    const ws = new WebSocket(wsUrl());
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      this.handlers.onStatus("connected");
      this.handlers.onOpen?.();
      this.pingTimer = setInterval(() => this.send({ type: "ping", t: Date.now() }), 20_000);
    };
    ws.onmessage = (msg) => {
      if (typeof msg.data !== "string") return;
      try {
        this.handlers.onEvent(JSON.parse(msg.data) as ServerEvent);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.ws = null;
      if (this.manualClose) {
        this.handlers.onStatus("disconnected");
        return;
      }
      this.retries += 1;
      const delay = Math.min(10_000, 500 * 2 ** Math.min(this.retries, 5));
      this.handlers.onStatus("reconnecting");
      this.retryTimer = setTimeout(() => this.open(), delay);
    };
    ws.onerror = () => {
      /* onclose follows and handles reconnection */
    };
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(event: ClientEvent): boolean {
    if (!this.connected) return false;
    this.ws!.send(JSON.stringify(event));
    return true;
  }

  sendAudio(buf: ArrayBuffer): void {
    // Drop audio instead of queueing when the socket is congested (keeps latency bounded).
    if (this.connected && this.ws!.bufferedAmount < 256 * 1024) this.ws!.send(buf);
  }

  close(): void {
    this.manualClose = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close(1000, "client stop");
    this.ws = null;
    this.handlers.onStatus("disconnected");
  }
}
