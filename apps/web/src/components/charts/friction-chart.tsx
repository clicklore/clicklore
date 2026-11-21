'use client';

import type { FrictionResponse, FrictionType } from '@clicklore/protocol/api';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FRICTION_COLORS, FRICTION_META } from '@/components/element-meta';
import { formatCompact } from '@/lib/format';
import { axisProps, bucketTick, ChartTooltip, CompleteBucketsNote } from './chart-tooltip';

const ORDER: FrictionType[] = [
  'rage_click',
  'dead_click',
  'error_click',
  'failed_action',
  'slow_interaction',
  'field_error',
];

export function FrictionChart({ series }: { series: FrictionResponse['series'] }) {
  const complete = series.filter((point) => !point.partial);
  const bucket = series.some((point) => point.start.slice(11, 13) !== '00') ? 'hour' : 'day';
  const tooltipSeries = ORDER.map((t) => ({
    key: t,
    label: FRICTION_META[t].label,
    color: FRICTION_COLORS[t],
  }));
  return (
    <div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={complete}
            margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
            barCategoryGap="18%"
          >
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
              cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
              content={(props) => (
                <ChartTooltip
                  active={props.active}
                  payload={props.payload as never}
                  label={props.label as string}
                  bucket={bucket}
                  series={tooltipSeries}
                />
              )}
            />
            {ORDER.map((t, i) => (
              <Bar
                key={t}
                dataKey={t}
                stackId="f"
                fill={FRICTION_COLORS[t]}
                radius={i === ORDER.length - 1 ? [2, 2, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {complete.length < series.length && <CompleteBucketsNote bucket={bucket} />}
    </div>
  );
}
