import type { OverviewResponse, RangeQuery } from '@clicklore/protocol/api';
import type { Metadata } from 'next';
import { OverviewPanel } from '@/components/charts/overview-panel';
import { elementName, FRICTION_META, FrictionIcon } from '@/components/element-meta';
import { InstallCallout } from '@/components/install-callout';
import { ListCard, ListRow } from '@/components/list-card';
import { LivePill } from '@/components/live/live-pill';
import { PageHeader } from '@/components/page-header';
import { RangePicker } from '@/components/shell/range-picker';
import { apiFetch } from '@/lib/api';
import { formatCompact, formatPercent } from '@/lib/format';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { parseRange, rangeLabel, rangeQuery } from '@/lib/range';

export const metadata: Metadata = { title: 'Overview' };

export default async function OverviewPage({ params, searchParams }: ProjectPageProps) {
  const [{ projectId, project, base }, sp] = await Promise.all([
    getProjectContext(params),
    searchParams,
  ]);
  const range = parseRange(sp.range);
  const q = rangeQuery(range);

  const data = await apiFetch<OverviewResponse>(`/api/projects/${projectId}/overview`, {
    query: { range } satisfies RangeQuery,
  });
  const areas = data.featureAreas;
  const maxAreaClicks = Math.max(1, ...areas.map((a) => a.clicks));

  const maxClicks = Math.max(1, ...data.topElements.map((e) => e.clicks));
  const maxFriction = Math.max(1, ...data.topFriction.map((f) => f.count));
  const maxViews = Math.max(1, ...data.topPages.map((p) => p.views));

  return (
    <>
      <PageHeader
        title="Overview"
        description={`What people did in ${project.name}, ${rangeLabel(range)}.`}
        actions={
          <>
            <LivePill projectId={projectId} />
            <RangePicker value={range} interval={data.range} />
          </>
        }
      />
      {!project.firstEventAt && <InstallCallout projectId={projectId} />}
      <OverviewPanel kpis={data.kpis} series={data.series} bucket={data.bucket} />

      <div
        className={
          areas.length > 0
            ? 'mt-5 grid gap-5 lg:grid-cols-2 2xl:grid-cols-4'
            : 'mt-5 grid gap-5 lg:grid-cols-3'
        }
      >
        <ListCard title="Top features" href={`${base}/features${q}`} empty="No clicks yet.">
          {data.topElements.length > 0 &&
            data.topElements.map((e) => (
              <ListRow
                key={e.id}
                href={`${base}/features/${e.id}${q}`}
                bar={e.clicks / maxClicks}
                value={formatCompact(e.clicks)}
              >
                <span className="block truncate">{elementName(e)}</span>
                <span
                  className="block truncate text-[11px] text-muted-foreground"
                  title="Audience includes people with an impression or click"
                >
                  {formatCompact(e.people)} clickers · {formatPercent(e.usageRate)} of audience
                </span>
              </ListRow>
            ))}
        </ListCard>

        <ListCard
          title="Top friction"
          href={`${base}/friction${q}`}
          empty="No friction detected. Nice."
        >
          {data.topFriction.length > 0 &&
            data.topFriction.map((f) => (
              <ListRow
                key={`${f.element.id}-${f.type}-${f.route}`}
                href={`${base}/features/${f.element.id}${q}`}
                bar={f.count / maxFriction}
                tone="friction"
                value={formatCompact(f.count)}
              >
                <span className="flex items-center gap-1.5">
                  <FrictionIcon type={f.type} className="shrink-0" />
                  <span className="truncate">{elementName(f.element)}</span>
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {FRICTION_META[f.type].label} · {formatCompact(f.people)} people · {f.route}
                </span>
              </ListRow>
            ))}
        </ListCard>

        <ListCard title="Top pages" href={`${base}/pages${q}`} empty="No page views yet.">
          {data.topPages.length > 0 &&
            data.topPages.map((p) => (
              <ListRow
                key={p.route}
                bar={p.views / maxViews}
                tone="muted"
                value={formatCompact(p.views)}
              >
                <span className="block truncate font-mono text-xs">{p.route}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {formatCompact(p.visitors)} visitors
                  {p.friction > 0 && ` · ${formatCompact(p.friction)} friction`}
                </span>
              </ListRow>
            ))}
        </ListCard>

        {areas.length > 0 && (
          <ListCard title="Feature areas" href={`${base}/features${q}`} hrefLabel="Features">
            {areas.map((a) => (
              <ListRow
                key={a.area}
                href={`${base}/features${rangeQuery(range, { area: a.area })}`}
                bar={a.clicks / maxAreaClicks}
                value={formatCompact(a.clicks)}
              >
                <span className="block truncate">{a.area}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {a.elements} {a.elements === 1 ? 'element' : 'elements'}
                  {a.unused > 0 && ` · ${a.unused} unused`}
                </span>
              </ListRow>
            ))}
          </ListCard>
        )}
      </div>
    </>
  );
}
