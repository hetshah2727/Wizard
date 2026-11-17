import { Mark } from "./icons";

export default function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="fade-up px-6 py-12 text-center" data-testid="empty-state">
      <span className="float mx-auto grid h-11 w-11 place-items-center rounded-full bg-subtle text-faint">
        <Mark className="scale-125" />
      </span>
      <p className="mt-3 text-sm font-medium text-fg">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
