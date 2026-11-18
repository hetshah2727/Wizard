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

/** One report as a scannable list row: thumbnail, title, voice instruction, when, status. */
export default function ReportRow({ report, index = 0 }: { report: ReportSummary; index?: number }) {
  const fresh = Date.now() - new Date(report.created_at).getTime() < 30_000;
  const said = report.transcription?.trim();
  return (
    <li style={{ "--i": index } as React.CSSProperties} className={fresh ? "row-new" : undefined}>
      <Link
        href={`/reports/${report.id}`}
        className="row-interactive group relative flex items-center gap-4 px-4 py-3 transition-colors duration-200 hover:bg-subtle active:bg-secondary sm:px-5"
        data-testid="report-row"
      >
        {/* accent bar slides in on hover */}
        <span className="absolute inset-y-2 left-0 w-[3px] origin-center scale-y-0 rounded-r bg-accent transition-transform duration-300 group-hover:scale-y-100" aria-hidden="true" />
        <ReportImage
          src={assetUrl(report.annotated_url)}
          alt=""
          compact
          className="row-thumb h-12 w-20 shrink-0 rounded-md border border-line object-cover object-top"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-fg transition-colors group-hover:text-primary">{report.title}</p>
            {report.status === "draft" ? (
              <span className="shrink-0 rounded-full bg-warn-soft px-2 py-px text-[11px] font-medium text-warn">Draft</span>
            ) : (
              <span className="shrink-0 rounded-full bg-success-soft px-2 py-px text-[11px] font-medium text-success">Saved</span>
            )}
            {fresh ? <span className="shrink-0 rounded-full bg-accent-soft px-2 py-px text-[11px] font-semibold text-primary">New</span> : null}
          </div>
          {said ? (
            <p className="flex min-w-0 items-center gap-1 text-[13px] text-muted">
              <Mic size={12} className="shrink-0 text-faint" />
              <span className="truncate italic">“{said}”</span>
            </p>
          ) : (
            <p className="truncate text-[13px] text-muted">{report.requested_change || "No change described"}</p>
          )}
          <p className="text-[11.5px] text-faint sm:hidden" title={formatDate(report.created_at)}>
            {relativeDate(report.created_at)}
          </p>
        </div>
        <div className="hidden shrink-0 text-right text-xs text-faint sm:block">
          <p title={formatDate(report.created_at)}>{relativeDate(report.created_at)}</p>
          <p>
            {report.annotation_count} mark{report.annotation_count === 1 ? "" : "s"}
          </p>
        </div>
        <ChevronRight className="shrink-0 text-faint transition-transform duration-300 group-hover:translate-x-1 group-hover:text-primary" />
      </Link>
    </li>
  );
}
