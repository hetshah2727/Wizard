import Link from "next/link";
import type { ReportSummary } from "@/lib/types";
import { assetUrl } from "@/services/api";
import { ChevronRight, Mic } from "./icons";
import ReportImage from "./ReportImage";

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function relativeDate(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function StatusBadge({ status }: { status: ReportSummary["status"] }) {
  const draft = status === "draft";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
        draft ? "bg-warn-soft text-warn" : "bg-success-soft text-success"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${draft ? "bg-warn-solid" : "bg-success-solid"}`} aria-hidden="true" />
      {draft ? "Draft" : "Saved"}
    </span>
  );
}

/** One report as a list row: thumbnail zoomed onto the marks, title, spoken instruction, and aligned status / marks / time. */
export default function ReportRow({ report, index = 0 }: { report: ReportSummary; index?: number }) {
  const fresh = Date.now() - new Date(report.created_at).getTime() < 30_000;
  const said = report.transcription?.trim() || report.requested_change;
  const marks = `${report.annotation_count} mark${report.annotation_count === 1 ? "" : "s"}`;
  return (
    <li style={{ "--i": index } as React.CSSProperties} className={fresh ? "row-new" : undefined}>
      <Link
        href={`/reports/${report.id}`}
        className="row-interactive row-glass group flex items-center gap-4 px-4 py-3.5 sm:px-6"
        data-testid="report-row"
      >
        <ReportImage
          src={assetUrl(report.thumb_url || report.annotated_url)}
          alt=""
          compact
          className={`row-thumb h-[54px] w-[90px] shrink-0 rounded-2xl border border-line object-cover sm:h-[58px] sm:w-[96px] ${
            report.thumb_url ? "object-center" : "object-top"
          }`}
        />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[15px] font-semibold tracking-[-0.01em] text-heading sm:truncate">
            {report.title}
            {fresh ? <span className="ml-2 inline-block rounded-full bg-[image:var(--grad-action)] px-2 py-px align-middle text-[11px] font-bold text-white">New</span> : null}
          </p>
          {said ? (
            <p className="mt-0.5 hidden min-w-0 items-center gap-1.5 text-[13px] text-faint sm:flex" title={said}>
              <Mic size={12} className="shrink-0" />
              <span className="truncate">{said}</span>
            </p>
          ) : null}
          {/* phones: one meta line instead of columns */}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs whitespace-nowrap text-faint sm:hidden">
            <StatusBadge status={report.status} />
            <span>
              {marks} · <span title={formatDate(report.created_at)}>{relativeDate(report.created_at)}</span>
            </span>
          </p>
        </div>
        <div className="hidden w-20 shrink-0 sm:block">
          <StatusBadge status={report.status} />
        </div>
        <span className="hidden w-16 shrink-0 text-right text-[13px] text-faint tabular-nums sm:block">{marks}</span>
        <span className="hidden w-24 shrink-0 text-right text-[13px] text-faint sm:block" title={formatDate(report.created_at)}>
          {relativeDate(report.created_at)}
        </span>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-faint transition-all duration-300 group-hover:translate-x-0.5 group-hover:bg-ink group-hover:text-ink-fg"><ChevronRight /></span>
      </Link>
    </li>
  );
}
