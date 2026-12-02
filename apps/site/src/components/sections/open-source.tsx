import { ArrowUpRight } from 'lucide-react';
import { CodeBlock } from '@/components/code-block';
import { Tag } from '@/components/element-meta';
import { Code, Container, SectionHeading } from '@/components/ui';
import { GITHUB_URL } from '@/lib/utils';

const LICENCES = [
  { name: 'apps/server', role: 'Ingest, dashboard API, SDK bundle', licence: 'AGPL-3.0' },
  { name: 'apps/web', role: 'Dashboard', licence: 'AGPL-3.0' },
  { name: '@clicklore/browser', role: 'SDK, script tag', licence: 'MIT' },
  { name: '@clicklore/react · vue · angular', role: 'Framework adapters', licence: 'MIT' },
  { name: '@clicklore/annotate', role: 'Build-time annotation', licence: 'MIT' },
  { name: '@clicklore/protocol', role: 'Wire and API types', licence: 'MIT' },
];

const STACK = [
  { name: 'caddy', port: ':443', role: 'Automatic HTTPS (Let’s Encrypt)' },
  { name: 'server', port: ':7001', role: 'Fastify: ingest, API, SDK bundle' },
  { name: 'web', port: ':7002', role: 'Next.js dashboard' },
  { name: 'clickhouse', port: '', role: 'Events and rollups, TTL retention' },
  { name: 'postgres', port: '', role: 'Accounts, workspaces, projects' },
];

const SPEC: { k: string; v: React.ReactNode }[] = [
  { k: 'Script bundle', v: 'Under 12 KB gzip. The budget is enforced at build time.' },
  { k: 'Runtime dependencies', v: 'None.' },
  {
    k: 'Host app safety',
    v: (
      <>
        Never throws into your app. The public API, listeners and the fetch, XHR and history patches
        run inside <Code>safe()</Code>.
      </>
    ),
  },
  {
    k: 'Input values',
    v: (
      <>
        Off unless you opt in with <Code>captureInputValues</Code> or <Code>data-cl-capture</Code>.
        Never passwords, hidden or file inputs, payment fields, one-time codes or secret-like
        fields.
      </>
    ),
  },
  {
    k: 'Redaction',
    v: (
      <>
        Emails, long numbers, UUIDs and tokens in labels, messages and values. Ids, JWTs and emails
        in paths become <Code>:id</Code>. Query strings are never sent.
      </>
    ),
  },
  { k: 'IP addresses', v: 'Never stored. No cookies; a few localStorage keys.' },
  {
    k: 'Consent',
    v: (
      <>
        With <Code>requireConsent</Code> nothing is sent or stored until <Code>optIn()</Code>.{' '}
        <Code>optOut()</Code> drops queued data and stored ids in every open tab.
      </>
    ),
  },
  {
    k: 'Delivery',
    v: 'Gzipped batches without a CORS preflight. Retries survive reloads and are deduplicated by batch id.',
  },
  {
    k: 'AI (optional)',
    v: (
      <>
        Off without <Code>FIREWORKS_API_KEY</Code>. Daily token budgets per project, workspace and
        instance. The model never writes SQL.
      </>
    ),
  },
];

export function OpenSource() {
  return (
    <section id="self-host" className="border-b py-20 sm:py-24">
      <Container>
        <SectionHeading
          label="Open source & self-hosting"
          title="The same product, on your own server."
        >
          <p>
            Everything is in one public repository. Use the hosted app, or run the full stack on one
            machine with Docker. Nothing phones home: the only outbound calls go to Fireworks, and
            only after you set an AI key.
          </p>
        </SectionHeading>

        <div className="mt-12 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col rounded-lg border bg-card">
            <div className="flex h-11 items-center border-b px-4 text-[13px] font-medium">
              Licences
            </div>
            <ul className="flex-1">
              {LICENCES.map((l) => (
                <li
                  key={l.name}
                  className="flex min-h-11 items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs">{l.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{l.role}</span>
                  </span>
                  <Tag tone={l.licence === 'MIT' ? 'muted' : 'ember'}>{l.licence}</Tag>
                </li>
              ))}
            </ul>
            <p className="border-t bg-muted/30 px-4 py-3 text-[13px]">
              Installing the SDK never places your application under the AGPL.
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <ol className="flex flex-col gap-3">
              <li>
                <CodeBlock
                  title="1 · clone and create .env"
                  code={
                    'git clone https://github.com/clicklore/clicklore.git\ncd clicklore\ncp .env.example .env'
                  }
                  copy="git clone https://github.com/clicklore/clicklore.git && cd clicklore && cp .env.example .env"
                />
              </li>
              <li className="px-1 text-[13px] leading-relaxed text-muted-foreground">
                In <Code>.env</Code>, set <Code>DOMAIN</Code>, <Code>POSTGRES_PASSWORD</Code> and{' '}
                <Code>CLICKHOUSE_PASSWORD</Code>.
              </li>
              <li>
                <CodeBlock title="2 · start the stack" code="docker compose up -d --build" />
              </li>
            </ol>
            <div className="rounded-lg border bg-card">
              <div className="flex h-11 items-center justify-between border-b px-4 text-[13px]">
                <span className="font-medium">compose.yaml</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  4 GB RAM · 2 cores · 20 GB disk
                </span>
              </div>
              <ul>
                {STACK.map((s) => (
                  <li
                    key={s.name}
                    className="flex h-10 items-center gap-3 border-b px-4 text-[13px] last:border-b-0"
                  >
                    <span className="size-1.5 shrink-0 rounded-[2px] bg-usage" aria-hidden="true" />
                    <span className="w-24 shrink-0 font-mono text-xs">{s.name}</span>
                    <span className="w-12 shrink-0 font-mono text-[11px] text-muted-foreground">
                      {s.port}
                    </span>
                    <span className="truncate text-muted-foreground">{s.role}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              On Coolify, deploy <Code>compose.coolify.yaml</Code>. Raw events are kept for 13
              months by default (<Code>RETENTION_DAYS</Code>). The first account becomes the owner
              and signup closes.{' '}
              <a
                href={`${GITHUB_URL}/blob/main/docs/self-hosting.md`}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-0.5 font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
              >
                Self-hosting guide
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
            </p>
          </div>
        </div>

        <div className="mt-16">
          <h3 className="text-lg font-semibold tracking-tight">
            Privacy and engineering, by default
          </h3>
          <dl className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {SPEC.map((s) => (
              <div key={s.k} className="bg-card px-4 py-3.5">
                <dt className="text-[13px] font-medium">{s.k}</dt>
                <dd className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{s.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Container>
    </section>
  );
}
