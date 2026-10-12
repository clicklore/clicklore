/** The first two routes as mono chips, then "+N". */
export function RouteChips({ routes }: { routes: string[] }) {
  const shown = routes.slice(0, 2);
  return (
    <div className="flex min-w-0 items-center gap-1">
      {shown.map((r) => (
        <span
          key={r}
          className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
        >
          {r}
        </span>
      ))}
      {routes.length > shown.length && (
        <span className="shrink-0 text-[11px] text-muted-foreground">
          +{routes.length - shown.length}
        </span>
      )}
    </div>
  );
}
