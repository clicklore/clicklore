/**
 * Static copies of the dashboard's visual grammar (apps/web/src/components/element-meta.tsx,
 * metrics.tsx, list-card.tsx), trimmed to what the site's sample data needs.
 */
import {
  Bug,
  ChevronsUpDown,
  Hourglass,
  Link2,
  type LucideIcon,
  MousePointerBan,
  MousePointerClick,
  ServerCrash,
  TextCursorInput,
  ToggleRight,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type Kind = 'button' | 'link' | 'input' | 'select' | 'switch';

export interface DemoElement {
  label: string;
  kind: Kind;
  component?: string;
  source?: string;
  /** explicit `data-track` name */
  track?: string;
}

export type FrictionType =
  | 'rage_click'
  | 'dead_click'
  | 'error_click'
  | 'failed_action'
  | 'slow_interaction'
  | 'field_error';

const KIND_ICONS: Record<Kind, LucideIcon> = {
  button: MousePointerClick,
  link: Link2,
  input: TextCursorInput,
  select: ChevronsUpDown,
  switch: ToggleRight,
};

export const FRICTION_META: Record<
  FrictionType,
  { label: string; short: string; icon: LucideIcon; hint: string }
> = {
  rage_click: { label: 'Rage clicks', short: 'Rage', icon: Zap, hint: '3+ rapid clicks' },
  dead_click: {
    label: 'Dead clicks',
    short: 'Dead',
    icon: MousePointerBan,
    hint: 'Nothing happened',
  },
  error_click: {
    label: 'Error after click',
    short: 'Error',
    icon: Bug,
    hint: 'JS error followed',
  },
  failed_action: {
    label: 'Failed request',
    short: 'Failed',
    icon: ServerCrash,
    hint: 'Request failed',
  },
  slow_interaction: {
    label: 'Slow response',
    short: 'Slow',
    icon: Hourglass,
    hint: '500ms+ to respond',
  },
  field_error: {
    label: 'Field errors',
    short: 'Field',
    icon: TriangleAlert,
    hint: 'Validation error',
  },
};

export const FRICTION_TYPES = Object.keys(FRICTION_META) as FrictionType[];

const nf = new Intl.NumberFormat('en-US');
export const formatNumber = (n: number) => nf.format(n);
export const formatPercent = (v: number) =>
  `${(v * 100).toFixed(v < 0.1 ? 1 : 0).replace(/\.0$/, '')}%`;

export function KindIcon({ kind, className }: { kind: Kind; className?: string }) {
  const Icon = KIND_ICONS[kind];
  return <Icon className={cn('size-3.5 text-muted-foreground', className)} aria-hidden="true" />;
}

export function FrictionIcon({ type, className }: { type: FrictionType; className?: string }) {
  const Icon = FRICTION_META[type].icon;
  return <Icon className={cn('size-3.5 text-friction', className)} aria-hidden="true" />;
}

export function origin(e: DemoElement): string | null {
  if (!e.source) return null;
  return e.component ? `${e.component} · ${e.source}` : e.source;
}

/** Label + `Component · file:line` in mono, as in the dashboard's ElementCell. */
export function ElementCell({ element, className }: { element: DemoElement; className?: string }) {
  const o = origin(element);
  return (
    <div className={cn('flex min-w-0 items-start gap-2.5', className)}>
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border bg-background">
        <KindIcon kind={element.kind} />
      </span>
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium text-foreground">{element.label}</span>
          {element.track && (
            <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
              {element.track}
            </span>
          )}
        </span>
        {o && (
          <span className="block truncate font-mono text-[11px] text-muted-foreground">{o}</span>
        )}
      </span>
    </div>
  );
}

/** Horizontal usage bar (0-1) with percentage; under 5% reads as unused (neutral). */
export function UsageBar({ value, className }: { value: number; className?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', pct < 0.05 ? 'bg-chart-3' : 'bg-usage')}
          style={{ width: `${Math.max(pct * 100, 2)}%` }}
        />
      </div>
      <span className="w-10 text-right text-xs tabular text-muted-foreground">
        {formatPercent(value)}
      </span>
    </div>
  );
}

/** Compact friction count in rose; `title` carries the per-type breakdown. */
export function FrictionBadge({ counts }: { counts: Partial<Record<FrictionType, number>> }) {
  const parts = FRICTION_TYPES.filter((t) => (counts[t] ?? 0) > 0);
  const total = parts.reduce((s, t) => s + (counts[t] ?? 0), 0);
  if (total === 0) return <span className="text-xs text-muted-foreground">—</span>;
  const top = parts.reduce((a, b) => ((counts[b] ?? 0) > (counts[a] ?? 0) ? b : a), parts[0]!);
  const Icon = FRICTION_META[top].icon;
  const breakdown = parts
    .map((t) => `${formatNumber(counts[t] ?? 0)} ${FRICTION_META[t].label.toLowerCase()}`)
    .join(', ');
  return (
    <span
      title={breakdown}
      className="inline-flex items-center gap-1 rounded-md bg-friction-soft px-1.5 py-0.5 text-xs font-medium text-friction tabular"
    >
      <Icon className="size-3" aria-hidden="true" />
      {formatNumber(total)}
      <span className="sr-only">friction events: {breakdown}</span>
    </span>
  );
}

const BAR_TONES = {
  ember: 'bg-ember/8',
  friction: 'bg-friction/7',
} as const;

/** The faint bar behind a row showing its share of the largest value (parent must be relative). */
export function MagnitudeBar({
  value,
  tone = 'ember',
  className = 'inset-y-1',
}: {
  value: number;
  tone?: keyof typeof BAR_TONES;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('absolute left-1 rounded-[4px]', BAR_TONES[tone], className)}
      style={{ width: `calc(${Math.max(0, Math.min(1, value)) * 100}% - 8px)` }}
    />
  );
}

/** Tiny inline trend line (static SVG). */
export function Sparkline({
  values,
  tone = 'ember',
  width = 72,
  height = 20,
  className,
}: {
  values: number[];
  tone?: 'ember' | 'friction' | 'muted';
  width?: number;
  height?: number;
  className?: string;
}) {
  const max = Math.max(...values, 1);
  const step = width / (values.length - 1);
  const line = values
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${(i * step).toFixed(1)} ${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`,
    )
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

/** 6px rectangular tag. */
export function Tag({
  children,
  tone = 'muted',
  className,
}: {
  children: React.ReactNode;
  tone?: 'muted' | 'ember' | 'friction' | 'usage';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium',
        tone === 'muted' && 'bg-muted text-muted-foreground',
        tone === 'ember' &&
          'border border-ember/20 bg-ember-soft/60 text-ember-strong dark:text-ember',
        tone === 'friction' && 'bg-friction-soft text-friction',
        tone === 'usage' && 'bg-usage-soft text-usage',
        className,
      )}
    >
      {children}
    </span>
  );
}
