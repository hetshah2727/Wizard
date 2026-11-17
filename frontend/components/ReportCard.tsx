import Link from "next/link";
import type { ReportSummary } from "@/lib/types";
import { assetUrl } from "@/services/api";
import { ChevronRight } from "./icons";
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

/** One report as a scannable list row: thumbnail, title, requested change, when, status. */
export default function ReportRow({ report, index = 0 }: { report: ReportSummary; index?: number }) {
  return (
    <li style={{ "--i": index } as React.CSSProperties}>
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
            ) : null}
          </div>
          <p className="truncate text-[13px] text-muted">{report.requested_change || "No change described"}</p>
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
