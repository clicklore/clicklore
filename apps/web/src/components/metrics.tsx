import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Horizontal usage bar (0-1) with percentage. */
export function UsageBar({ value, className }: { value: number | null; className?: string }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', pct < 0.05 ? 'bg-chart-3' : 'bg-usage')}
          style={{ width: `${Math.max(pct * 100, value === null ? 0 : 2)}%` }}
        />
      </div>
      <span className="w-9 text-right text-xs tabular text-muted-foreground">
        {formatPercent(value)}
      </span>
    </div>
  );
}

/** Percentage delta vs previous period. `invert` = lower is better (e.g. friction). */
export function Delta({
  value,
  invert = false,
  className,
}: {
  value: number | null;
  invert?: boolean;
  className?: string;
}) {
  if (value === null) {
    return <span className={cn('text-xs text-muted-foreground', className)}>new</span>;
  }
  if (Math.abs(value) < 0.005) {
    return <span className={cn('text-xs text-muted-foreground tabular', className)}>±0%</span>;
  }
  const up = value > 0;
  const good = invert ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-medium tabular',
        good ? 'text-usage' : 'text-friction',
        className,
      )}
    >
      <Icon className="size-3" />
      {formatPercent(Math.abs(value))}
    </span>
  );
}

/** Tiny inline trend line (server-rendered SVG, no client JS). */
export function Sparkline({
  values,
  className,
  tone = 'ember',
}: {
  values: number[];
  className?: string;
  tone?: 'ember' | 'friction' | 'muted';
}) {
  const width = 72;
  const height = 20;
  if (values.length < 2) {
    return <svg width={width} height={height} className={className} aria-hidden="true" />;
  }
  const max = Math.max(...values, 1);
  const step = width / (values.length - 1);
  const points = values.map((v, i) => [i * step, height - 2 - (v / max) * (height - 4)] as const);
  const line = points
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('');
  const area = `${line}L${width} ${height}L0 ${height}Z`;
  const color =
    tone === 'friction' ? 'var(--friction)' : tone === 'muted' ? 'var(--chart-3)' : 'var(--ember)';
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('overflow-visible', className)}
      aria-hidden="true"
    >
      <path d={area} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.4} strokeLinejoin="round" />
    </svg>
  );
}

export function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tracking-tight tabular">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** A row of stats in one bordered strip (detail pages). `className` sets the grid columns. */
export function StatStrip({
  stats,
  className,
}: {
  stats: { label: string; value: React.ReactNode }[];
  className?: string;
}) {
  return (
    <section
      className={cn(
        'mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border',
        className,
      )}
    >
      {stats.map((s) => (
        <div key={s.label} className="bg-card px-4 py-3">
          <Stat label={s.label} value={s.value} />
        </div>
      ))}
    </section>
  );
}
