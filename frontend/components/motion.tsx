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
  /** false until the thumb is measured (server render, first paint): the active item paints its own pill meanwhile */
  const placed = !!box;
  return { ref, style, placed };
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
  const { ref, style, placed } = useSlidingThumb<HTMLDivElement>('[aria-selected="true"]', value);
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
      className={`relative inline-flex rounded-full p-1 ${bordered ? "glass" : ""} ${className}`}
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
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors duration-300 ${
              on ? `text-ink-fg ${placed ? "" : "bg-ink"}` : "text-muted hover:text-fg"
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

/** "Good morning" etc. — set after mount so server and client render the same first frame. */
export function useGreeting() {
  const [g, setG] = useState<{ text: string; night: boolean }>({ text: "Hello", night: false });
  useEffect(() => {
    const h = new Date().getHours();
    if (h < 5) setG({ text: "Up late", night: true });
    else if (h < 12) setG({ text: "Good morning", night: false });
    else if (h < 17) setG({ text: "Good afternoon", night: false });
    else if (h < 21) setG({ text: "Good evening", night: true });
    else setG({ text: "Good night", night: true });
  }, []);
  return g;
}

/**
 * Page title block from the reference: a small sun-marked eyebrow, then a bold near-black title in
 * which one word may carry the gradient, then a short grey line.
 */
export function PageHeader({
  eyebrow,
  eyebrowIcon,
  title,
  accent,
  children,
  aside,
}: {
  eyebrow: React.ReactNode;
  eyebrowIcon?: React.ReactNode;
  title: string;
  /** a word of the title to set in the gradient */
  accent?: string;
  children?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  const parts = accent && title.includes(accent) ? title.split(accent) : null;
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="text-eyebrow flex items-center gap-1.5">
          {eyebrowIcon}
          {eyebrow}
        </p>
        <h1 className="text-page mt-2">
          {parts ? (
            <>
              {parts[0]}
              <span className="text-gradient">{accent}</span>
              {parts.slice(1).join(accent)}
            </>
          ) : (
            title
          )}
        </h1>
        {children ? <div className="mt-2 max-w-xl text-[15px] text-muted">{children}</div> : null}
      </div>
      {aside}
    </div>
  );
}

/** Placeholder rows that match ReportRow's shape while the list loads. */
export function RowSkeletons({ count = 4 }: { count?: number }) {
  return (
    <ul className="divide-y divide-line" aria-busy="true" aria-label="Loading reports" data-testid="row-skeletons">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-3.5 sm:px-6" style={{ opacity: 1 - i * 0.18 }}>
          <span className="skeleton h-14 w-24 shrink-0 rounded-2xl" />
          <span className="flex-1 space-y-2">
            <span className="skeleton block h-3.5 w-2/5 rounded-full" />
            <span className="skeleton block h-3 w-3/5 rounded-full" />
          </span>
          <span className="skeleton hidden h-3 w-14 rounded-full sm:block" />
        </li>
      ))}
    </ul>
  );
}
