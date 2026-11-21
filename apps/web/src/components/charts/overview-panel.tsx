'use client';

import type { OverviewResponse } from '@clicklore/protocol/api';
import { useId, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Delta } from '@/components/metrics';
import { delta, formatCompact } from '@/lib/format';
import { cn } from '@/lib/utils';
import { axisProps, bucketTick, ChartTooltip, CompleteBucketsNote } from './chart-tooltip';

type MetricKey = 'people' | 'sessions' | 'clicks' | 'friction';

const METRICS: { key: MetricKey; label: string; color: string; invert?: boolean }[] = [
  { key: 'people', label: 'People', color: 'var(--ember)' },
  { key: 'sessions', label: 'Sessions', color: 'var(--chart-2)' },
  { key: 'clicks', label: 'Clicks', color: 'var(--ember)' },
  { key: 'friction', label: 'Friction events', color: 'var(--friction)', invert: true },
];

export function OverviewPanel({
  kpis,
  series,
  bucket,
}: {
  kpis: OverviewResponse['kpis'];
  series: OverviewResponse['series'];
  bucket: OverviewResponse['bucket'];
}) {
  const complete = series.filter((point) => !point.partial);
  const [metric, setMetric] = useState<MetricKey>('people');
  const gradientId = useId().replace(/:/g, '');
  const active = METRICS.find((m) => m.key === metric) ?? METRICS[0]!;

  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      <fieldset className="grid min-w-0 grid-cols-2 border-b lg:grid-cols-4">
        <legend className="sr-only">Chart metric</legend>
        {METRICS.map((m, i) => {
          const kpi = kpis[m.key];
          const selected = m.key === metric;
          return (
            <button
              key={m.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setMetric(m.key)}
              className={cn(
                'relative px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none',
                i > 0 && 'border-l',
                i === 2 && 'max-lg:border-l-0 max-lg:border-t',
                i === 3 && 'max-lg:border-t',
              )}
            >
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="size-1.5 rounded-full" style={{ background: m.color }} />
                {m.label}
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular">
                  {formatCompact(kpi.value)}
                </span>
                <Delta value={delta(kpi.value, kpi.previous)} invert={m.invert} />
              </div>
              {selected && (
                <span
                  className="absolute inset-x-0 bottom-0 h-0.5"
                  style={{ background: m.color }}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </fieldset>
      <div className="h-64 px-2 pt-4 pb-2">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={complete} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={active.color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={active.color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="start"
              tickFormatter={(start: string) => bucketTick(start, bucket)}
              minTickGap={32}
              tickMargin={8}
              {...axisProps}
            />
            <YAxis
              width={44}
              tickFormatter={(v: number) => formatCompact(v)}
              allowDecimals={false}
              {...axisProps}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
              content={(props) => (
                <ChartTooltip
                  active={props.active}
                  payload={props.payload as never}
                  label={props.label as string}
                  bucket={bucket}
                  series={[{ key: active.key, label: active.label, color: active.color }]}
                />
              )}
            />
            <Area
              type="monotone"
              dataKey={active.key}
              stroke={active.color}
              strokeWidth={1.8}
              fill={`url(#${gradientId})`}
              isAnimationActive={false}
              activeDot={{ r: 3.5, strokeWidth: 0, fill: active.color }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {complete.length < series.length && (
        <div className="px-4 pb-3">
          <CompleteBucketsNote bucket={bucket} />
        </div>
      )}
    </section>
  );
}
