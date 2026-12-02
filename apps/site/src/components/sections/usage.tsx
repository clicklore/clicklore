import {
  type DemoElement,
  ElementCell,
  FRICTION_META,
  FRICTION_TYPES,
  type FrictionType,
  formatNumber,
  formatPercent,
  Tag,
} from '@/components/element-meta';
import { EL } from '@/components/preview/data';
import { Code, Container, SectionHeading } from '@/components/ui';
import { cn } from '@/lib/utils';

function Case({
  tag,
  element,
  saw,
  clicked,
  verdict,
  detail,
}: {
  tag: string;
  element: DemoElement;
  saw: number;
  clicked: number;
  verdict: string;
  detail: string;
}) {
  const rate = clicked / saw;
  const unused = rate < 0.05;
  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <ElementCell element={element} className="text-[13px]" />
        <Tag tone={unused ? 'muted' : 'usage'}>{tag}</Tag>
      </div>
      <div className="grid grid-cols-3 divide-x border-b">
        {[
          ['Saw', formatNumber(saw)],
          ['Clicked', formatNumber(clicked)],
          ['Usage', formatPercent(rate)],
        ].map(([k, v]) => (
          <div key={k} className="px-4 py-3">
            <div className="text-xs text-muted-foreground">{k}</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular">{v}</div>
          </div>
        ))}
      </div>
      <div className="px-4 pt-4">
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full', unused ? 'bg-chart-3' : 'bg-usage')}
            style={{ width: `${Math.max(rate * 100, 1)}%` }}
          />
        </div>
      </div>
      <div className="px-4 pt-3 pb-4">
        <p className="text-[13px] font-medium">{verdict}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

const RULES: Record<FrictionType, { rule: React.ReactNode; example: string }> = {
  rage_click: {
    rule: '3 or more clicks within 1s inside a 30px radius.',
    example: '4 clicks · src/components/Export.tsx:42',
  },
  dead_click: {
    rule: 'A click on an interactive element with no DOM change, navigation, request, focus change or new window within 1s.',
    example: 'StatusChip · src/components/InvoiceTable.tsx:131',
  },
  error_click: {
    rule: 'An uncaught error within 1s after a click.',
    example: "TypeError: Cannot read properties of undefined (reading 'plan')",
  },
  failed_action: {
    rule: 'A fetch or XHR that started within 2s after a click and returned 400 or more, or failed on the network.',
    example: 'POST /api/exports · 500',
  },
  slow_interaction: {
    rule: <>An Event Timing entry of 500ms or more (INP “poor”), attributed to its target.</>,
    example: '1.4s · InvoiceFilters · src/components/InvoiceFilters.tsx:23',
  },
  field_error: {
    rule: (
      <>
        An <Code>invalid</Code> event or <Code>aria-invalid="true"</Code> on a form field.
      </>
    ),
    example: "Please include an '@' in the email address.",
  },
};

export function Usage() {
  return (
    <section id="usage" className="border-b py-20 sm:py-24">
      <Container>
        <SectionHeading
          label="Usage, not just clicks"
          title="Tell “nobody uses it” from “nobody sees it”."
        >
          <p>
            The SDK records which interactive elements were at least half visible on each page view.
            Usage is people who clicked divided by people who saw or clicked, so a low click count
            comes with its reason.
          </p>
        </SectionHeading>

        <p className="mt-10 text-[13px] text-muted-foreground">
          Both sit at the bottom of a click ranking, with 4 and 13 clicks last week.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Case
            tag="Unused"
            element={EL.autoReminders}
            saw={820}
            clicked={4}
            verdict="Most people who see this never use it."
            detail="820 people had it on screen. 4 turned it on. Rethink it or remove it."
          />
          <Case
            tag="Rarely seen"
            element={EL.bulkEdit}
            saw={14}
            clicked={11}
            verdict="Almost everyone who finds it uses it."
            detail="Only 14 people scrolled far enough to see it, and 11 of them clicked. Move it up."
          />
        </div>

        <div className="mt-20 grid grid-cols-1 gap-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">Six struggle signals</h3>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              Detected in the browser, so the server stays simple and cheap. Each one is attributed
              to the element that caused it and lands on the same row as its usage.
            </p>
            <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
              Request paths are templated before they leave the browser:{' '}
              <Code>/api/invoices/:id</Code>.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
            {FRICTION_TYPES.map((t) => {
              const meta = FRICTION_META[t];
              const Icon = meta.icon;
              return (
                <div key={t} className="flex flex-col bg-card p-4">
                  <div className="flex items-center gap-2">
                    <Icon className="size-3.5 text-friction" aria-hidden="true" />
                    <span className="text-[13px] font-medium">{meta.label}</span>
                    <span className="ml-auto font-mono text-[11px] text-muted-foreground">{t}</span>
                  </div>
                  <p className="mt-2 flex-1 text-[13px] leading-relaxed text-muted-foreground">
                    {RULES[t].rule}
                  </p>
                  <p className="mt-3 truncate rounded-md bg-friction-soft/50 px-2 py-1 font-mono text-[11px] text-foreground/80">
                    {RULES[t].example}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </Container>
    </section>
  );
}
