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
    <div className="fade-up px-6 py-14 text-center" data-testid="empty-state">
      {/* the glowing "+" tile from the reference */}
      <span className="glass float glow-plus mx-auto block h-20 w-20 rounded-[24px]" aria-hidden="true" />
      <p className="mt-5 text-[17px] font-bold tracking-[-0.02em] text-heading">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
