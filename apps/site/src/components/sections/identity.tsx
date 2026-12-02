import { ArrowDown, ArrowRight } from 'lucide-react';
import { CodeBlock } from '@/components/code-block';
import { ElementCell, formatNumber } from '@/components/element-meta';
import { Code, Container, SectionHeading } from '@/components/ui';
import { cn } from '@/lib/utils';

const SOURCE = `export function ExportDialog({ rows }: { rows: Invoice[] }) {
  const [format, setFormat] = useState<Format>('csv');

  return (
    <Dialog>
      <Button onClick={() => exportRows(rows, format)}>
        Export CSV
      </Button>`;

const SEGMENTS = [
  { part: '*', meaning: 'Has a click handler. React and Vue keep handlers out of the DOM.' },
  { part: 'ExportDialog', meaning: 'Component: the nearest capitalized function or class.' },
  { part: 'src/components/Export.tsx:42', meaning: 'File and line. The line is for display only.' },
  {
    part: '#k3f9a',
    meaning:
      'Signature: a hash of the tag, attribute names, key attribute values and handler source.',
  },
];

/** Weekly clicks on Export CSV; history continues across both edits. */
const WEEKS = [96, 104, 111, 118, 126, 131, 140, 149, 155, 171, 188, 224];
const EDITS = [
  { week: 4, date: 'Oct 6', what: <>Label changed: “Export” → “Export CSV”</> },
  {
    week: 8,
    date: 'Nov 3',
    what: (
      <>
        15 lines added above: <Code>Export.tsx:27</Code> → <Code>Export.tsx:42</Code>
      </>
    ),
  },
];

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2.5 flex items-center gap-2 text-[13px]">
        <span className="grid grid-cols-1 size-5 place-items-center rounded-md border bg-card text-[11px] font-medium tabular text-muted-foreground">
          {n}
        </span>
        <span className="font-medium">{title}</span>
      </div>
      {children}
    </div>
  );
}

function Connector({ down = false, className }: { down?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center text-muted-foreground/70', className)}>
      {!down && <ArrowRight className="hidden size-4 lg:block" aria-hidden="true" />}
      <ArrowDown className={cn('size-4', !down && 'lg:hidden')} aria-hidden="true" />
    </div>
  );
}

function HistoryChart() {
  const w = 600;
  const h = 88;
  const max = Math.max(...WEEKS);
  const step = w / (WEEKS.length - 1);
  const pts = WEEKS.map((v, i) => [i * step, h - 6 - (v / max) * (h - 16)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  return (
    <div className="relative mt-4">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="block h-24 w-full"
        aria-hidden="true"
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={0}
            x2={w}
            y1={h * f}
            y2={h * f}
            stroke="var(--chart-grid)"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {EDITS.map((e) => (
          <line
            key={e.week}
            x1={e.week * step}
            x2={e.week * step}
            y1={0}
            y2={h}
            stroke="var(--muted-foreground)"
            strokeDasharray="3 3"
            opacity={0.5}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <path d={`${line}L${w} ${h}L0 ${h}Z`} fill="var(--ember)" opacity={0.1} />
        <path
          d={line}
          fill="none"
          stroke="var(--ember)"
          strokeWidth={1.6}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {EDITS.map((e, i) => (
        <span
          key={e.week}
          className="absolute top-0 grid grid-cols-1 size-4 -translate-x-1/2 place-items-center rounded-[4px] border bg-card text-[10px] font-medium tabular"
          style={{ left: `${(e.week / (WEEKS.length - 1)) * 100}%` }}
        >
          {i + 1}
        </span>
      ))}
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground tabular">
        <span>Week of Sep 8</span>
        <span>weekly clicks</span>
        <span>Week of Nov 24</span>
      </div>
    </div>
  );
}

export function Identity() {
  return (
    <section id="identity" className="border-b py-20 sm:py-24">
      <Container>
        <SectionHeading label="Element identity" title="Survives refactors.">
          <p>
            <Code>@clicklore/annotate</Code> runs at build time and stamps each interactive element
            with its component, file, line and a structural signature. Clicklore keys the element on
            the signature, not the line or the label, so its history stays in one place while the
            code around it changes.
          </p>
        </SectionHeading>

        <div className="mt-12 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)]">
          <Step n={1} title="Your source">
            <CodeBlock
              title="src/components/Export.tsx"
              code={SOURCE}
              lineNumbers
              startLine={37}
              highlight={42}
              copyable={false}
            />
          </Step>
          <Connector className="lg:mt-[7.5rem]" />
          <Step n={2} title="Build output">
            <figure className="overflow-hidden rounded-lg border bg-card">
              <figcaption className="flex h-9 items-center border-b bg-muted/40 px-4 font-mono text-[11px] text-muted-foreground">
                rendered DOM
              </figcaption>
              <pre className="overflow-x-auto px-4 py-3 font-mono text-[12.5px] leading-5">
                <code className="block min-w-max">
                  <span className="text-muted-foreground">&lt;</span>button{'\n  '}
                  <span className="text-muted-foreground">data-cl=&quot;</span>
                  <span className="font-semibold text-ember-strong dark:text-ember">*</span>
                  ExportDialog{' '}
                  <span className="text-muted-foreground">src/components/Export.tsx:42</span>{' '}
                  <span className="font-semibold text-ember-strong dark:text-ember">#k3f9a</span>
                  <span className="text-muted-foreground">&quot;</span>
                  {'\n'}
                  <span className="text-muted-foreground">&gt;</span>
                  {'\n  '}Export CSV{'\n'}
                  <span className="text-muted-foreground">&lt;/button&gt;</span>
                </code>
              </pre>
              <dl className="border-t text-[12.5px]">
                {SEGMENTS.map((s) => (
                  <div
                    key={s.part}
                    className="grid grid-cols-[13.5rem_1fr] gap-3 border-b px-4 py-2 last:border-b-0"
                  >
                    <dt className="truncate font-mono text-[11.5px] text-foreground">{s.part}</dt>
                    <dd className="text-muted-foreground">{s.meaning}</dd>
                  </div>
                ))}
              </dl>
            </figure>
          </Step>
        </div>

        <Connector down className="my-4" />

        <Step n={3} title="In Clicklore">
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-4 py-3">
              <ElementCell
                element={{
                  label: 'Export CSV',
                  kind: 'button',
                  component: 'ExportDialog',
                  source: 'src/components/Export.tsx:42',
                }}
                className="text-[13px]"
              />
              <span className="font-mono text-[11px] text-muted-foreground">id 2kq9x7m1c4f</span>
              <span className="ml-auto text-xs text-muted-foreground tabular">
                {formatNumber(WEEKS.reduce((s, v) => s + v, 0))} clicks · one continuous history
              </span>
            </div>
            <div className="grid grid-cols-1 gap-6 px-4 pt-2 pb-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <HistoryChart />
              <ol className="space-y-3 self-center text-[13px]">
                {EDITS.map((e, i) => (
                  <li key={e.week} className="flex gap-2.5">
                    <span className="mt-px grid grid-cols-1 size-4 shrink-0 place-items-center rounded-[4px] border text-[10px] font-medium tabular">
                      {i + 1}
                    </span>
                    <span>
                      <span className="text-muted-foreground tabular">{e.date}</span>{' '}
                      <span className="text-foreground">{e.what}</span>
                      <span className="block text-xs text-usage">Same element, history kept</span>
                    </span>
                  </li>
                ))}
                <li className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
                  A new element starts when the handler is renamed or the tag or link target
                  changes. List items rendered from one JSX node share one id.
                </li>
              </ol>
            </div>
          </div>
        </Step>

        <p className="mt-6 font-mono text-[11.5px] text-muted-foreground">
          Vite · webpack · Rollup · esbuild · Rspack · Next.js 16 (Turbopack) · Vue templates
        </p>
      </Container>
    </section>
  );
}
