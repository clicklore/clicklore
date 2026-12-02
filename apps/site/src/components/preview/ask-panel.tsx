'use client';

import { ArrowDownRight, ArrowUpRight, Check, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  type DemoElement,
  ElementCell,
  FRICTION_META,
  type FrictionType,
  formatNumber,
  formatPercent,
} from '@/components/element-meta';
import { cn } from '@/lib/utils';
import { EL } from './data';

interface Step {
  label: string;
  rows: number;
  ms: number;
}

interface Answer {
  question: string;
  steps: Step[];
  lead: React.ReactNode;
  table: React.ReactNode;
  after?: React.ReactNode;
}

const mono = (s: string) => <code className="font-mono text-[12px]">{s}</code>;

function Table({
  head,
  rows,
  align,
}: {
  head: string[];
  rows: React.ReactNode[][];
  /** per column: right-align numbers */
  align: ('l' | 'r')[];
}) {
  return (
    <div className="my-3 overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[30rem] text-[13px]">
        <thead>
          <tr className="h-8 border-b bg-muted/40 text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th
                key={h}
                className={cn('px-3 font-medium', align[i] === 'r' ? 'text-right' : 'text-left')}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static rows
            <tr key={ri} className="border-b last:border-b-0">
              {r.map((cell, ci) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: static cells
                  key={ci}
                  className={cn('h-11 px-3', align[ci] === 'r' && 'text-right tabular')}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const usageRow = (e: DemoElement, saw: number, clicked: number) => [
  <ElementCell key="e" element={e} />,
  formatNumber(saw),
  formatNumber(clicked),
  <span key="u" className="text-muted-foreground">
    {formatPercent(clicked / saw)}
  </span>,
];

function Change({ before, after }: { before: number; after: number }) {
  if (before === 0) return <span className="text-xs font-medium text-friction">new</span>;
  const up = after > before;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-medium tabular',
        up ? 'text-friction' : 'text-usage',
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {formatPercent(Math.abs(after / before - 1))}
    </span>
  );
}

const signal = (t: FrictionType) => {
  const Icon = FRICTION_META[t].icon;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon className="size-3.5 text-friction" aria-hidden="true" />
      {FRICTION_META[t].label}
    </span>
  );
};

const person = (name: string, org: string) => (
  <span className="block min-w-0">
    <span className="block truncate font-medium">{name}</span>
    <span className="block truncate font-mono text-[11px] text-muted-foreground">org: {org}</span>
  </span>
);

const ANSWERS: Answer[] = [
  {
    question: 'Which settings controls do people see most but rarely click?',
    steps: [
      { label: 'Elements by usage on /settings', rows: 23, ms: 142 },
      { label: 'Scroll depth on /settings', rows: 1, ms: 61 },
    ],
    lead: (
      <>
        Four controls on {mono('/settings')} are used by fewer than 5% of the people who see them.
        All four sit below the first screen.
      </>
    ),
    table: (
      <Table
        head={['Element', 'Saw', 'Clicked', 'Usage']}
        align={['l', 'r', 'r', 'r']}
        rows={[
          usageRow(EL.autoReminders, 820, 4),
          usageRow(EL.currency, 1102, 31),
          usageRow(EL.webhook, 646, 22),
          usageRow(EL.exportSchedule, 512, 19),
        ]}
      />
    ),
    after: (
      <>
        People who open {mono('/settings')} scroll a median 38% of the page.{' '}
        <strong className="font-medium">Auto-reminders</strong> is the clearest case: 820 people saw
        it and 4 turned it on.
      </>
    ),
  },
  {
    question: 'Who hit the failed export this week?',
    steps: [
      { label: 'Friction on Export CSV', rows: 2, ms: 98 },
      { label: 'People with failed requests', rows: 92, ms: 117 },
    ],
    lead: (
      <>
        92 people had a failed request on <strong className="font-medium">Export CSV</strong> (
        {mono('POST /api/exports → 500')}). The failures start on Tue, Nov 24. The most affected:
      </>
    ),
    table: (
      <Table
        head={['Person', 'Plan', 'Failed', 'Last failure']}
        align={['l', 'l', 'r', 'r']}
        rows={[
          [person('Maria Koch', 'northwind'), 'Pro', '9', '2 hr. ago'],
          [person('Dev Patel', 'halcyon'), 'Pro', '7', '5 hr. ago'],
          [person('Lena Ortiz', 'brightwater'), 'Team', '6', '1 day ago'],
          [person('Sam Okafor', 'kestrel'), 'Pro', '5', '2 days ago'],
        ]}
      />
    ),
    after: <>21 of them rage-clicked the button right after a failure.</>,
  },
  {
    question: "Did friction change after Tuesday's release?",
    steps: [
      { label: 'Friction by element, Nov 17–23', rows: 31, ms: 133 },
      { label: 'Friction by element, Nov 24–30', rows: 34, ms: 128 },
    ],
    lead: <>Yes, on two elements. Everything else is within a few events of the week before.</>,
    table: (
      <Table
        head={['Element', 'Signal', 'Before', 'After', 'Change']}
        align={['l', 'l', 'r', 'r', 'r']}
        rows={[
          [
            <ElementCell key="e" element={EL.exportCsv} />,
            signal('failed_action'),
            '22',
            '187',
            <Change key="c" before={22} after={187} />,
          ],
          [
            <ElementCell key="e" element={EL.savePrefs} />,
            signal('rage_click'),
            '9',
            '61',
            <Change key="c" before={9} after={61} />,
          ],
          [
            <ElementCell key="e" element={EL.savePrefs} />,
            signal('error_click'),
            '0',
            '58',
            <Change key="c" before={0} after={58} />,
          ],
        ]}
      />
    ),
    after: (
      <>
        The errors on <strong className="font-medium">Save preferences</strong> are all{' '}
        {mono("TypeError: Cannot read properties of undefined (reading 'plan')")}.
      </>
    ),
  },
];

export function AskPanel() {
  const [index, setIndex] = useState(0);
  const a = ANSWERS[index]!;
  return (
    <div className="flex flex-col gap-5 p-4 sm:p-5">
      <div className="flex flex-wrap gap-2">
        {ANSWERS.map((x, i) => (
          <button
            key={x.question}
            type="button"
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
            className={cn(
              'rounded-md border bg-card px-3 py-1.5 text-left text-[13px] text-foreground/85 transition-colors hover:border-ember/40 hover:bg-ember-soft/40 hover:text-foreground',
              i === index && 'border-ember/40 bg-ember-soft/40 text-foreground',
            )}
          >
            {x.question}
          </button>
        ))}
      </div>

      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-lg rounded-br-sm bg-secondary px-3.5 py-2 text-[13px] leading-relaxed text-secondary-foreground">
          {a.question}
        </p>
      </div>

      <article className="flex gap-3">
        <span className="mt-0.5 grid grid-cols-1 size-6 shrink-0 place-items-center rounded-md bg-ember-soft">
          <Sparkles className="size-3.5 text-ember-strong dark:text-ember" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
          <ul className="mb-2 space-y-0.5">
            {a.steps.map((s) => (
              <li
                key={s.label}
                className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
              >
                <Check className="size-3 shrink-0 text-usage" aria-label="done" />
                <span className="truncate">{s.label}</span>
                <span className="shrink-0 tabular opacity-70">
                  · {formatNumber(s.rows)} {s.rows === 1 ? 'row' : 'rows'} · {s.ms}ms
                </span>
              </li>
            ))}
          </ul>
          <p>{a.lead}</p>
          {a.table}
          {a.after && <p>{a.after}</p>}
          <p className="mt-3 text-xs text-muted-foreground">
            Read-only queries on this project only. The model never writes SQL.
          </p>
        </div>
      </article>
    </div>
  );
}
