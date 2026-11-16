import Link from "next/link";
import type { ReportSummary } from "@/lib/types";
import { assetUrl } from "@/services/api";

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function ReportCard({ report }: { report: ReportSummary }) {
  return (
    <Link
      href={`/reports/${report.id}`}
      className="card group flex flex-col overflow-hidden transition hover:border-brand-500/50 hover:shadow-md"
    >
      <div className="aspect-[16/10] overflow-hidden bg-slate-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetUrl(report.annotated_url)}
          alt={report.title}
          loading="lazy"
          className="h-full w-full object-cover object-top transition group-hover:scale-[1.02]"
        />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="flex items-center gap-2">
          <h3 className="line-clamp-1 flex-1 text-sm font-semibold text-slate-900">{report.title}</h3>
          {report.status === "draft" ? (
            <span className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-orange-700">
              draft
            </span>
          ) : null}
        </div>
        <p className="line-clamp-2 text-xs text-slate-500">{report.requested_change || "—"}</p>
        <div className="mt-auto flex justify-between pt-2 text-[11px] text-slate-400">
          <span>{formatDate(report.created_at)}</span>
          <span>
            {report.annotation_count} annotation{report.annotation_count === 1 ? "" : "s"}
          </span>
        </div>
      </div>
    </Link>
  );
}
