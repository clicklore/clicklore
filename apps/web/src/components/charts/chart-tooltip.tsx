'use client';

import { formatCompact, formatDay } from '@/lib/format';

export interface TooltipSeries {
  key: string;
  label: string;
  color: string;
}

interface Payload {
  dataKey?: string | number;
  value?: number | string;
}

/** Shared tooltip for recharts charts keyed by `day`. */
export function ChartTooltip({
  active,
  payload,
  label,
  series,
}: {
  active?: boolean;
  payload?: readonly Payload[];
  label?: string | number;
  series: TooltipSeries[];
}) {
  if (!active || !payload?.length) return null;
  const byKey = new Map(payload.map((p) => [String(p.dataKey), Number(p.value ?? 0)]));
  return (
    <div className="min-w-36 rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="mb-1.5 font-medium text-foreground">{formatDay(String(label))}</div>
      <div className="space-y-1">
        {series
          .filter((s) => byKey.has(s.key))
          .map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
              <span className="flex-1 text-muted-foreground">{s.label}</span>
              <span className="font-medium tabular text-foreground">
                {formatCompact(byKey.get(s.key) ?? 0)}
              </span>
            </div>
          ))}
      </div>
    </div>
  );
}

export const axisProps = {
  stroke: 'var(--muted-foreground)',
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;
