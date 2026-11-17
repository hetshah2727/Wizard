"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Measures the active child of `container` (matched by `selector`) so a thumb can glide to it.
 * Re-measures on resize and whenever `dep` changes.
 */
export function useSlidingThumb<T extends HTMLElement>(selector: string, dep: unknown) {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const measure = useCallback(() => {
    const root = ref.current;
    const el = root?.querySelector<HTMLElement>(selector);
    if (!root || !el) return setBox(null);
    setBox({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  }, [selector]);
  useIsoLayoutEffect(measure, [measure, dep]);
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    // fonts can shift widths after first paint
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [measure]);
  const style: React.CSSProperties = box
    ? { width: box.w, height: box.h, transform: `translate(${box.x}px, ${box.y}px)`, opacity: 1 }
    : { opacity: 0 };
  return { ref, style };
}

export interface SegmentItem<V extends string> {
  id: V;
  label: string;
  icon?: React.ReactNode;
}

/** Segmented tablist with a thumb that slides between options; ←/→/Home/End move between tabs. */
export function Segmented<V extends string>({
  items,
  value,
  onChange,
  label,
  className = "",
  bordered = true,
}: {
  items: readonly SegmentItem<V>[];
  value: V;
  onChange: (v: V) => void;
  label: string;
  className?: string;
  bordered?: boolean;
}) {
  const { ref, style } = useSlidingThumb<HTMLDivElement>('[aria-selected="true"]', value);
  const onKey = (e: React.KeyboardEvent) => {
    const i = items.findIndex((x) => x.id === value);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % items.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = items.length - 1;
    if (n < 0) return;
    e.preventDefault();
    onChange(items[n].id);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n]?.focus();
  };
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={label}
      onKeyDown={onKey}
      className={`relative inline-flex rounded-lg p-0.5 ${bordered ? "border border-line bg-surface" : ""} ${className}`}
    >
      <span className="slider-thumb bg-ink" style={style} aria-hidden="true" />
      {items.map((f) => {
        const on = value === f.id;
        return (
          <button
            key={f.id}
            role="tab"
            type="button"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(f.id)}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors duration-300 ${
              on ? "text-ink-fg" : "text-muted hover:text-fg"
            }`}
          >
            {f.icon}
            {f.label}
          </button>
        );
      })}
    </div>
  );
}

/** Height-animating container for content that opens and closes. */
export function Reveal({ open, children, id }: { open: boolean; children: React.ReactNode; id?: string }) {
  // keep children mounted while closing so the exit animates, then drop them
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) return setMounted(true);
    const t = setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : 450);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <div className="reveal" data-open={open ? "1" : "0"} id={id} aria-hidden={!open || undefined} inert={!open || undefined}>
      <div>{mounted ? children : null}</div>
    </div>
  );
}

/** Animates a number toward its target (ease-out, ~500ms). */
export function useCountUp(target: number, ms = 500) {
  const [n, setN] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (prefersReducedMotion() || from.current === target) {
      from.current = target;
      setN(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setN(Math.round(a + (target - a) * eased));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return n;
}

function isTyping(el: Element | null) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable;
}

/** Single-key shortcut that stays out of the way while the user is typing. */
export function useHotkey(key: string, handler: (e: KeyboardEvent) => void, enabled = true) {
  const h = useRef(handler);
  h.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== key || e.metaKey || e.ctrlKey || e.altKey || isTyping(document.activeElement)) return;
      h.current(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, enabled]);
}

/** Placeholder rows that match ReportRow's shape while the list loads. */
export function RowSkeletons({ count = 4 }: { count?: number }) {
  return (
    <ul className="divide-y divide-line" aria-busy="true" aria-label="Loading reports" data-testid="row-skeletons">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-3 sm:px-5" style={{ opacity: 1 - i * 0.18 }}>
          <span className="skeleton rounded-md h-12 w-20 shrink-0" />
          <span className="flex-1 space-y-2">
            <span className="skeleton rounded-md block h-3.5 w-2/5" />
            <span className="skeleton rounded-md block h-3 w-3/5" />
          </span>
          <span className="skeleton rounded-md hidden h-3 w-14 sm:block" />
        </li>
      ))}
    </ul>
  );
}
