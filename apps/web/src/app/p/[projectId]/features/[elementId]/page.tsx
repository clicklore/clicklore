import type { ElementDetailResponse } from '@clicklore/protocol/api';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ElementChart } from '@/components/charts/element-chart';
import { CopyButton } from '@/components/copy-button';
import {
  AreaChip,
  elementName,
  FRICTION_META,
  FrictionIcon,
  KindIcon,
} from '@/components/element-meta';
import { ListCard, ListRow } from '@/components/list-card';
import { Stat } from '@/components/metrics';
import { PageHeader } from '@/components/page-header';
import { PersonName } from '@/components/person';
import { RangePicker } from '@/components/shell/range-picker';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';
import { formatCompact, formatPercent, formatRelative } from '@/lib/format';
import { getInsights } from '@/lib/insights';
import type { ProjectPageProps } from '@/lib/params';
import { parseRange } from '@/lib/range';

export const metadata: Metadata = { title: 'Feature' };

export default async function ElementPage({
  params,
  searchParams,
}: ProjectPageProps<{ elementId: string }>) {
  const [{ projectId, elementId }, sp] = await Promise.all([params, searchParams]);
  const range = parseRange(sp.range);
  const base = `/p/${projectId}`;
  const rangeQs = range === '30d' ? '' : `?range=${range}`;

  const [data, insights] = await Promise.all([
    apiFetch<ElementDetailResponse>(
      `/api/projects/${projectId}/elements/${encodeURIComponent(elementId)}`,
      { query: { range } },
    ),
    getInsights(projectId),
  ]);
  const el = data.element;
  const insight = insights.byId.get(el.id);
  const maxRouteClicks = Math.max(1, ...data.byRoute.map((r) => r.clicks));
  const maxLabel = Math.max(1, ...data.labels.map((l) => l.clicks));

  return (
    <>
      <Link
        href={`${base}/features${rangeQs}`}
        className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
        Features
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-md border bg-card">
              <KindIcon kind={el.kind} className="size-4" />
            </span>
            <span className="truncate">{elementName(el)}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge variant="muted" className="capitalize">
              {el.kind}
            </Badge>
            {insight && <AreaChip area={insight.area} className="text-[11px] leading-5 px-1.5" />}
            {el.track && (
              <Badge variant="ember" className="font-mono">
                {el.track}
              </Badge>
            )}
            {el.source ? (
              <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs">
                {el.component && <span className="text-foreground">{el.component}</span>}
                <span className="truncate">{el.source}</span>
                <CopyButton value={el.source} label="Copy source path" />
              </span>
            ) : (
              el.selector && <span className="truncate font-mono text-xs">{el.selector}</span>
            )}
          </span>
        }
        actions={<RangePicker value={range} />}
      />

      <section className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-5">
        {[
          { label: 'Clicks', value: formatCompact(el.clicks) },
          { label: 'People who clicked', value: formatCompact(el.people) },
          { label: 'People who saw it', value: formatCompact(el.viewers) },
          { label: 'Usage rate', value: formatPercent(el.usageRate) },
          {
            label: 'People with friction',
            value: (
              <span className={el.frictionPeople > 0 ? 'text-friction' : undefined}>
                {formatCompact(el.frictionPeople)}
              </span>
            ),
          },
        ].map((s) => (
          <div key={s.label} className="bg-card px-4 py-3">
            <Stat label={s.label} value={s.value} />
          </div>
        ))}
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="rounded-lg border bg-card p-4 lg:col-span-2">
          <h2 className="mb-3 text-[13px] font-medium">Activity</h2>
          <ElementChart series={data.series} />
        </section>
        <div className="flex flex-col gap-5">
          <UsageFunnel viewers={el.viewers} people={el.people} />
          <section className="rounded-lg border bg-card p-4 text-[13px]">
            <h2 className="mb-3 font-medium">Details</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              {insight && (
                <>
                  <Detail term="Feature area">{insight.area}</Detail>
                  <Detail term="Purpose">
                    <span className="capitalize">{insight.intent}</span> · {insight.name}
                  </Detail>
                </>
              )}
              <Detail term="First seen">{formatRelative(el.firstSeen)}</Detail>
              <Detail term="Last seen">{formatRelative(el.lastSeen)}</Detail>
              {el.href && (
                <Detail term="Links to" mono>
                  {el.href}
                </Detail>
              )}
              {el.selector && (
                <Detail term="Selector" mono>
                  {el.selector}
                </Detail>
              )}
              <Detail term="Element id" mono>
                {el.id}
              </Detail>
            </dl>
          </section>
        </div>
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-3">
        <ListCard title="By page" empty="No page data.">
          {data.byRoute.length > 0 &&
            data.byRoute.map((r) => (
              <ListRow
                key={r.route}
                bar={r.clicks / maxRouteClicks}
                value={formatCompact(r.clicks)}
              >
                <span className="block truncate font-mono text-xs">{r.route}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {formatCompact(r.people)} people · seen {formatCompact(r.impressions)}×
                </span>
              </ListRow>
            ))}
        </ListCard>
        <ListCard title="Label variants" empty="Single label.">
          {data.labels.length > 0 &&
            data.labels.map((l) => (
              <ListRow
                key={l.label}
                bar={l.clicks / maxLabel}
                tone="muted"
                value={formatCompact(l.clicks)}
              >
                <span className="block truncate">
                  {l.label || <em className="text-muted-foreground">no label</em>}
                </span>
              </ListRow>
            ))}
        </ListCard>
        <ListCard title="Top people" empty="Nobody clicked this yet.">
          {data.topPeople.length > 0 &&
            data.topPeople.map((p) => (
              <ListRow
                key={p.personId}
                href={`${base}/people/${encodeURIComponent(p.personId)}${rangeQs}`}
                value={formatCompact(p.clicks)}
              >
                <PersonName personId={p.personId} userId={p.userId} />
              </ListRow>
            ))}
        </ListCard>
      </div>

      <ListCard title="Recent friction" className="mt-5" empty="No friction on this element. 🎉">
        {data.recentFriction.length > 0 &&
          data.recentFriction.slice(0, 12).map((f) => (
            <ListRow
              key={`${f.sessionId}-${f.ts}-${f.type}`}
              href={`${base}/sessions/${encodeURIComponent(f.sessionId)}`}
              value={
                <span className="text-xs font-normal text-muted-foreground">
                  {formatRelative(f.ts)}
                </span>
              }
            >
              <span className="flex items-center gap-2">
                <FrictionIcon type={f.type} />
                <span className="font-medium">{FRICTION_META[f.type].label}</span>
                {f.detail && (
                  <span className="truncate font-mono text-xs text-muted-foreground">
                    {f.detail}
                  </span>
                )}
              </span>
              <span className="block truncate pl-5.5 font-mono text-[11px] text-muted-foreground">
                {f.personId}
              </span>
            </ListRow>
          ))}
      </ListCard>
    </>
  );
}

function Detail({
  term,
  children,
  mono,
}: {
  term: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className={mono ? 'truncate font-mono text-xs leading-5' : 'truncate'}>{children}</dd>
    </>
  );
}

function UsageFunnel({ viewers, people }: { viewers: number; people: number }) {
  const rate = viewers > 0 ? people / viewers : null;
  const steps = [
    { label: 'Saw it', value: viewers, width: 1 },
    { label: 'Clicked it', value: people, width: viewers > 0 ? people / viewers : 0 },
  ];
  return (
    <section className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[13px] font-medium">Saw → clicked</h2>
        <span className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground tabular">{formatPercent(rate)}</span>{' '}
          conversion
        </span>
      </div>
      <div className="space-y-2.5">
        {steps.map((s, i) => (
          <div key={s.label}>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-muted-foreground">{s.label}</span>
              <span className="font-medium tabular">{formatCompact(s.value)} people</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={
                  i === 0 ? 'h-full rounded-full bg-chart-3' : 'h-full rounded-full bg-ember'
                }
                style={{ width: `${Math.max(s.width * 100, s.value > 0 ? 2 : 0)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      {viewers > 0 && rate !== null && rate < 0.05 && (
        <p className="mt-3 rounded-md bg-ember-soft px-2.5 py-1.5 text-xs text-ember-strong dark:text-ember">
          Most people who see this never use it. It may be hard to notice, or not needed.
        </p>
      )}
    </section>
  );
}
