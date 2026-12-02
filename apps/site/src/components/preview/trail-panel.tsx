import {
  ArrowRightFromLine,
  Bug,
  Eye,
  FileText,
  LogIn,
  type LucideIcon,
  MousePointerClick,
  UserCheck,
} from 'lucide-react';
import { FRICTION_META, type FrictionType, formatNumber } from '@/components/element-meta';
import { cn } from '@/lib/utils';
import { EL } from './data';

type TrailType = 'impressions' | 'click' | 'error' | 'page_leave' | FrictionType;

interface TrailEvent {
  at: string;
  type: TrailType;
  text: React.ReactNode;
  sub?: string;
}

const ICONS: Record<'impressions' | 'click' | 'error' | 'page_leave', LucideIcon> = {
  impressions: Eye,
  click: MousePointerClick,
  error: Bug,
  page_leave: ArrowRightFromLine,
};

const isFriction = (t: TrailType): t is FrictionType => t in FRICTION_META;

const b = (s: string) => <strong className="font-medium">{s}</strong>;

const PAGES: { path: string; at: string; events: TrailEvent[] }[] = [
  {
    path: '/invoices',
    at: '0:00',
    events: [
      { at: '0:01', type: 'impressions', text: 'Saw 14 interactive elements' },
      {
        at: '0:06',
        type: 'click',
        text: <>Clicked {b(EL.filterStatus.label)}</>,
        sub: EL.filterStatus.source,
      },
      {
        at: '0:07',
        type: 'slow_interaction',
        text: <>Slow response on {b(EL.filterStatus.label)}</>,
        sub: `1.4s · ${EL.filterStatus.source}`,
      },
      {
        at: '0:21',
        type: 'click',
        text: <>Clicked {b(EL.exportCsv.label)}</>,
        sub: EL.exportCsv.source,
      },
      {
        at: '0:22',
        type: 'failed_action',
        text: <>Failed request on {b(EL.exportCsv.label)}</>,
        sub: `POST /api/exports · 500 · ${EL.exportCsv.source}`,
      },
      {
        at: '0:24',
        type: 'rage_click',
        text: <>Rage clicks on {b(EL.exportCsv.label)}</>,
        sub: `4 clicks · ${EL.exportCsv.source}`,
      },
    ],
  },
  {
    path: '/settings/billing',
    at: '0:41',
    events: [
      {
        at: '0:52',
        type: 'click',
        text: <>Clicked {b(EL.savePrefs.label)}</>,
        sub: EL.savePrefs.source,
      },
      {
        at: '0:52',
        type: 'error',
        text: 'JavaScript error',
        sub: "TypeError: Cannot read properties of undefined (reading 'plan')",
      },
      {
        at: '0:52',
        type: 'error_click',
        text: <>Error after click on {b(EL.savePrefs.label)}</>,
        sub: EL.savePrefs.source,
      },
      { at: '1:30', type: 'page_leave', text: 'Left page', sub: '49s visible · 38% scrolled' },
    ],
  },
];

const META: [string, React.ReactNode][] = [
  ['Duration', '1m 30s'],
  ['Pages', '2'],
  [
    'Friction',
    <span key="f" className="text-friction">
      {formatNumber(4)} events
    </span>,
  ],
  ['Browser', 'Chrome 131 · macOS'],
  ['Screen', '1440×900'],
  ['Entry', 'google.com'],
];

export function TrailPanel() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[15rem_1fr]">
      <aside className="border-b p-4 lg:border-r lg:border-b-0">
        <div className="flex items-center gap-2.5">
          <span className="grid grid-cols-1 size-8 place-items-center rounded-md border bg-muted text-xs font-medium">
            MK
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium">Maria Koch</span>
            <span className="block truncate font-mono text-[11px] text-muted-foreground">
              u_4821
            </span>
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            plan: pro
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            org: northwind
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs lg:grid-cols-1">
          {META.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="truncate text-right tabular">{v}</dd>
            </div>
          ))}
        </dl>
      </aside>

      <ol className="space-y-3 p-4">
        <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <LogIn className="size-3.5" aria-hidden="true" />
            Session started
          </span>
          <span className="inline-flex items-center gap-1.5">
            <UserCheck className="size-3.5" aria-hidden="true" />
            Identified <span className="font-mono">u_4821</span>
          </span>
        </li>
        {PAGES.map((p) => (
          <li key={p.path} className="overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center gap-3 border-b bg-muted/30 px-4 py-2">
              <FileText className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{p.path}</span>
              <span className="text-xs text-muted-foreground tabular">{p.at}</span>
            </div>
            <ol className="relative py-1.5">
              <span
                aria-hidden="true"
                className="absolute top-3 bottom-3 left-[27px] w-px bg-border"
              />
              {p.events.map((e) => (
                <TrailLine key={`${e.at}-${e.type}`} event={e} />
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}

function TrailLine({ event: e }: { event: TrailEvent }) {
  const friction = isFriction(e.type) || e.type === 'error';
  const Icon = isFriction(e.type) ? FRICTION_META[e.type].icon : ICONS[e.type];
  return (
    <li
      className={cn(
        'flex items-start gap-3 px-4 py-1.5 text-[13px]',
        friction && 'bg-friction-soft/40',
        e.type === 'impressions' && 'opacity-60',
      )}
    >
      <span
        className={cn(
          'relative z-10 mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border bg-card',
          friction && 'border-friction/40 bg-friction-soft',
          e.type === 'click' && 'border-ember/40',
        )}
      >
        <Icon
          className={cn(
            'size-3 text-muted-foreground',
            friction && 'text-friction',
            e.type === 'click' && 'text-ember',
          )}
          aria-hidden="true"
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate', friction && 'text-friction')}>{e.text}</span>
        {e.sub && (
          <span className="block truncate font-mono text-[11px] text-muted-foreground">
            {e.sub}
          </span>
        )}
      </span>
      <span className="shrink-0 pt-0.5 text-[11px] text-muted-foreground tabular">{e.at}</span>
    </li>
  );
}
