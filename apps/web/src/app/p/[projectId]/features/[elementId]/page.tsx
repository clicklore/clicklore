import type { ElementDetailResponse, ElementRow, Range, RangeQuery } from '@clicklore/protocol/api';
import type { Metadata } from 'next';
import { cache } from 'react';
import { BackLink } from '@/components/back-link';
import { ElementChart } from '@/components/charts/element-chart';
import { ElementHeader } from '@/components/element-header';
import { AreaChip, elementName, FRICTION_META, FrictionIcon } from '@/components/element-meta';
import { ListCard, ListRow } from '@/components/list-card';
import { StatStrip } from '@/components/metrics';
import { PersonName } from '@/components/person';
import { RangePicker } from '@/components/shell/range-picker';
import { Ago } from '@/components/time';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';
import { formatCompact, formatPercent } from '@/lib/format';
import { getInsights } from '@/lib/insights';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { parseRange, rangeQuery } from '@/lib/range';

type Props = ProjectPageProps<{ elementId: string }>;

const getElement = cache((projectId: number, elementId: string, range: Range) =>
  apiFetch<ElementDetailResponse>(
    `/api/projects/${projectId}/elements/${encodeURIComponent(elementId)}`,
    { query: { range } satisfies RangeQuery },
  ),
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ projectId }, { elementId }, sp] = await Promise.all([
    getProjectContext(params),
    params,
    searchParams,
  ]);
  const data = await getElement(projectId, elementId, parseRange(sp.range));
  return { title: elementName(data.element) };
}

export default async function ElementPage({ params, searchParams }: Props) {
  const [{ projectId, base }, { elementId }, sp] = await Promise.all([
    getProjectContext(params),
    params,
    searchParams,
  ]);
  const range = parseRange(sp.range);
  const rangeQs = rangeQuery(range);

  const [data, insights] = await Promise.all([
    getElement(projectId, elementId, range),
    getInsights(projectId),
  ]);
  const el = data.element;
  const insight = insights.byId.get(el.id);
  const maxRouteClicks = Math.max(1, ...data.byRoute.map((r) => r.clicks));
  const maxLabel = Math.max(1, ...data.labels.map((l) => l.clicks));

  return (
    <>
      <BackLink href={`${base}/features${rangeQs}`}>Features</BackLink>
      <ElementHeader
        element={el}
        badges={
          <>
            <Badge variant="muted" className="capitalize">
              {el.kind}
            </Badge>
            {insight && <AreaChip area={insight.area} className="text-[11px] leading-5 px-1.5" />}
            {el.track && (
              <Badge variant="ember" className="font-mono">
                {el.track}
              </Badge>
            )}
          </>
        }
        actions={<RangePicker value={range} interval={data.range} />}
      />

      <StatStrip
        className="sm:grid-cols-5"
        stats={[
          { label: 'Clicks', value: formatCompact(el.clicks) },
          { label: 'People who clicked', value: formatCompact(el.people) },
          { label: 'People with an impression', value: formatCompact(el.viewers) },
          { label: 'Usage rate', value: formatPercent(el.usageRate) },
          {
            label: 'People with friction',
            value: (
              <span className={el.frictionPeople > 0 ? 'text-friction' : undefined}>
                {formatCompact(el.frictionPeople)}
              </span>
            ),
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="rounded-lg border bg-card p-4 lg:col-span-2">
          <h2 className="mb-3 text-[13px] font-medium">Activity</h2>
          <ElementChart series={data.series} bucket={data.bucket} />
        </section>
        <div className="flex flex-col gap-5">
          <UsageFunnel audience={el.audience} people={el.people} usageRate={el.usageRate} />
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
              <Detail term="First seen">
                <Ago iso={el.firstSeen} />
              </Detail>
              <Detail term="Last seen">
                <Ago iso={el.lastSeen} />
              </Detail>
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
              value={<Ago iso={f.ts} className="text-xs font-normal text-muted-foreground" />}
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

function UsageFunnel({
  audience,
  people,
  usageRate,
}: Pick<ElementRow, 'audience' | 'people' | 'usageRate'>) {
  const steps = [
    { label: 'Saw or clicked it', value: audience, width: audience > 0 ? 1 : 0 },
    { label: 'Clicked it', value: people, width: usageRate ?? 0 },
  ];
  return (
    <section className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[13px] font-medium">Audience and clickers</h2>
        <span className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground tabular">{formatPercent(usageRate)}</span>{' '}
          clicked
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
      {usageRate !== null && usageRate < 0.05 && (
        <p className="mt-3 rounded-md bg-ember-soft px-2.5 py-1.5 text-xs text-ember-strong dark:text-ember">
          Fewer than 5% of the audience clicked in this period.
        </p>
      )}
    </section>
  );
}
