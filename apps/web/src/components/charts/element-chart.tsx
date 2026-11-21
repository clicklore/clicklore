'use client';

import type { ElementDetailResponse } from '@clicklore/protocol/api';
import { useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCompact } from '@/lib/format';
import { cn } from '@/lib/utils';
import { axisProps, bucketTick, ChartTooltip, CompleteBucketsNote } from './chart-tooltip';

type Key = 'clicks' | 'people' | 'impressions' | 'friction';

const SERIES: { key: Key; label: string; color: string }[] = [
  { key: 'clicks', label: 'Clicks', color: 'var(--ember)' },
  { key: 'people', label: 'People', color: 'var(--chart-2)' },
  { key: 'impressions', label: 'Impressions', color: 'var(--chart-3)' },
  { key: 'friction', label: 'Friction', color: 'var(--friction)' },
];

export function ElementChart({
  series,
  bucket,
}: {
  series: ElementDetailResponse['series'];
  bucket: ElementDetailResponse['bucket'];
}) {
  const complete = series.filter((point) => !point.partial);
  const [visible, setVisible] = useState<Record<Key, boolean>>({
    clicks: true,
    people: true,
    impressions: false,
    friction: true,
  });
  const shown = SERIES.filter((s) => visible[s.key]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {SERIES.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={visible[s.key]}
            onClick={() => setVisible((v) => ({ ...v, [s.key]: !v[s.key] }))}
            className={cn(
              'inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
              visible[s.key]
                ? 'bg-background text-foreground'
                : 'border-dashed text-muted-foreground opacity-70 hover:opacity-100',
            )}
          >
            <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
            {s.label}
          </button>
        ))}
      </div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={complete} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="el-clicks" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--ember)" stopOpacity={0.2} />
                <stop offset="100%" stopColor="var(--ember)" stopOpacity={0} />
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
              width={40}
              tickFormatter={(v: number) => formatCompact(v)}
              allowDecimals={false}
              {...axisProps}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border)' }}
              content={(props) => (
                <ChartTooltip
                  active={props.active}
                  payload={props.payload as never}
                  label={props.label as string}
                  bucket={bucket}
                  series={shown}
                />
              )}
            />
            {visible.impressions && (
              <Line
                type="monotone"
                dataKey="impressions"
                stroke="var(--chart-3)"
                strokeWidth={1.4}
                strokeDasharray="3 3"
                dot={false}
                isAnimationActive={false}
              />
            )}
            {visible.clicks && (
              <Area
                type="monotone"
                dataKey="clicks"
                stroke="var(--ember)"
                strokeWidth={1.8}
                fill="url(#el-clicks)"
                isAnimationActive={false}
              />
            )}
            {visible.people && (
              <Line
                type="monotone"
                dataKey="people"
                stroke="var(--chart-2)"
                strokeWidth={1.4}
                dot={false}
                isAnimationActive={false}
              />
            )}
            {visible.friction && (
              <Line
                type="monotone"
                dataKey="friction"
                stroke="var(--friction)"
                strokeWidth={1.4}
                dot={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {complete.length < series.length && <CompleteBucketsNote bucket={bucket} />}
    </div>
  );
}
