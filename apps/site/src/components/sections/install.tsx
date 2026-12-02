'use client';

import { ArrowUpRight, Bot, FileCode2 } from 'lucide-react';
import { useId, useState } from 'react';
import { CodeBlock } from '@/components/code-block';
import { Code, Container, SectionHeading } from '@/components/ui';
import { APP_URL, cn } from '@/lib/utils';

const HOST = APP_URL;

const AGENT_PROMPT = `Add Clicklore to this app by following https://clicklore.com/install.md.
Detect the framework and package manager, install the packages, add the
build-time annotation where it is supported, and wire up the provider.
Use host ${HOST}. Ask me for the project key (cl_…) from the
project's Settings page in the Clicklore dashboard; don't invent one.`;

interface Block {
  title: string;
  code: string;
  copy?: string;
}

const NEXT: Block[] = [
  {
    title: 'terminal',
    code: 'pnpm add @clicklore/browser @clicklore/react\npnpm add -D @clicklore/annotate',
  },
  {
    title: 'next.config.ts',
    code: `import { withClicklore } from '@clicklore/annotate/next';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true, // your existing config
};

export default withClicklore(nextConfig);`,
  },
  {
    title: 'app/layout.tsx',
    code: `import { Clicklore } from '@clicklore/react/next';
import type { ReactNode } from 'react';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Clicklore projectKey="cl_…" host="${HOST}">
          {children}
        </Clicklore>
      </body>
    </html>
  );
}`,
  },
];

const FRAMEWORKS = {
  react: {
    label: 'React (Vite)',
    note: (
      <>
        React Router: use <Code>ClickloreRoutes</Code> from{' '}
        <Code>@clicklore/react/react-router</Code> in place of <Code>Routes</Code> to report
        patterns like <Code>/projects/:id</Code>.
      </>
    ),
    blocks: [
      {
        title: 'terminal',
        code: 'pnpm add @clicklore/browser @clicklore/react\npnpm add -D @clicklore/annotate',
      },
      {
        title: 'vite.config.ts',
        code: `import clickloreAnnotate from '@clicklore/annotate/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [clickloreAnnotate(), react()],
});`,
      },
      {
        title: 'src/main.tsx',
        code: `import { ClickloreProvider } from '@clicklore/react';
import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <ClickloreProvider projectKey="cl_…" host="${HOST}">
    <App />
  </ClickloreProvider>,
);`,
      },
    ],
  },
  vue: {
    label: 'Vue 3',
    note: (
      <>
        Annotation needs Vue and <Code>@vue/compiler-sfc</Code> 3.4+. Nuxt: register the plugin in{' '}
        <Code>plugins/clicklore.client.ts</Code>.
      </>
    ),
    blocks: [
      {
        title: 'terminal',
        code: 'pnpm add @clicklore/browser @clicklore/vue\npnpm add -D @clicklore/annotate',
      },
      {
        title: 'vite.config.ts',
        code: `import { clickloreVue } from '@clicklore/annotate/vue';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    vue({
      template: { compilerOptions: { nodeTransforms: [clickloreVue()] } },
    }),
  ],
});`,
      },
      {
        title: 'src/main.ts',
        code: `import { ClicklorePlugin } from '@clicklore/vue';
import { createApp } from 'vue';
import App from './App.vue';
import router from './router';

const app = createApp(App);
app.use(router);
app.use(ClicklorePlugin, { projectKey: 'cl_…', host: '${HOST}', router });
app.mount('#app');`,
      },
    ],
  },
  angular: {
    label: 'Angular',
    note: (
      <>
        Angular 19+. Templates have no build-time annotation yet: elements are named by role, label
        and stable selector, or explicitly with <Code>data-track</Code>.
      </>
    ),
    blocks: [
      { title: 'terminal', code: 'pnpm add @clicklore/browser @clicklore/angular' },
      {
        title: 'src/app/app.config.ts',
        code: `import type { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideClicklore } from '@clicklore/angular';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideClicklore({ projectKey: 'cl_…', host: '${HOST}' }),
  ],
};`,
      },
    ],
  },
} satisfies Record<string, { label: string; note: React.ReactNode; blocks: Block[] }>;

type Framework = keyof typeof FRAMEWORKS;

const SCRIPT: Block[] = [
  {
    title: 'index.html, before </head>',
    code: `<script src="${HOST}/sdk/clicklore.js" data-key="cl_…" defer></script>`,
  },
  {
    title: 'after login (optional)',
    code: 'clicklore.identify(user.id, { plan: user.plan });',
  },
];

const TABS = [
  { id: 'agent', label: 'AI agent' },
  { id: 'next', label: 'Next.js' },
  { id: 'vite', label: 'Vite / Vue / Angular' },
  { id: 'script', label: 'Script tag' },
] as const;

type Tab = (typeof TABS)[number]['id'];

function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
  size = 'md',
}: {
  items: readonly { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border bg-card p-1"
    >
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'rounded-md px-3 font-medium text-muted-foreground transition-colors hover:text-foreground',
            size === 'md' ? 'h-8 text-[13px]' : 'h-7 text-xs',
            value === t.id && 'bg-secondary text-foreground',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  const [first, second, ...rest] = blocks;
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {first && <CodeBlock {...first} />}
        {second && <CodeBlock {...second} />}
      </div>
      {rest.map((b) => (
        <CodeBlock key={b.title} {...b} />
      ))}
    </div>
  );
}

function AgentTab() {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <CodeBlock title="prompt for Claude Code, Codex, Cursor or Antigravity" code={AGENT_PROMPT} />
      <div className="flex flex-col rounded-lg border bg-card">
        <div className="flex items-center gap-2 border-b px-4 py-3 text-[13px] font-medium">
          <Bot className="size-4 text-muted-foreground" aria-hidden="true" />
          Written for agents
        </div>
        <div className="flex-1 space-y-3 px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
          <p>
            Any agent that can fetch a URL. The instructions cover Next.js, Vite + React, Vue,
            Angular and the script tag, plus identify, consent and CSP.
          </p>
          <p>
            Self-hosting? Tell it to use <Code>https://&lt;your-domain&gt;</Code> as the host.
          </p>
        </div>
        <div className="grid grid-cols-2 border-t">
          {[
            { href: '/install.md', label: '/install.md' },
            { href: '/llms.txt', label: '/llms.txt' },
          ].map((l, i) => (
            <a
              key={l.href}
              href={l.href}
              className={cn(
                'flex h-10 items-center justify-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground',
                i === 0 && 'border-r',
              )}
            >
              <FileCode2 className="size-3.5" aria-hidden="true" />
              {l.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Install() {
  const [tab, setTab] = useState<Tab>('agent');
  const [fw, setFw] = useState<Framework>('react');
  const panelId = useId();
  const framework = FRAMEWORKS[fw];

  return (
    <section id="install" className="border-b py-20 sm:py-24">
      <Container>
        <SectionHeading
          label="Install"
          title="Install with your coding agent, or in three files by hand."
        >
          <p>
            Every snippet below is complete. Find the project key under Settings in the dashboard;
            it is public by design, like any analytics key, and checked against your allowed
            origins.
          </p>
        </SectionHeading>

        <div className="mt-10">
          <Segmented items={TABS} value={tab} onChange={setTab} label="Install method" />
          <div id={panelId} role="tabpanel" className="mt-4">
            {tab === 'agent' && <AgentTab />}
            {tab === 'next' && (
              <div className="space-y-3">
                <Blocks blocks={NEXT} />
                <p className="text-xs text-muted-foreground">
                  Next.js 16+, App Router. <Code>{'<Clicklore>'}</Code> reports route templates such
                  as <Code>/projects/[id]</Code>. <Code>withClicklore</Code> works with Turbopack
                  and webpack, in both routers.
                </p>
              </div>
            )}
            {tab === 'vite' && (
              <div className="space-y-3">
                <Segmented
                  items={(Object.keys(FRAMEWORKS) as Framework[]).map((id) => ({
                    id,
                    label: FRAMEWORKS[id].label,
                  }))}
                  value={fw}
                  onChange={setFw}
                  label="Framework"
                  size="sm"
                />
                <Blocks blocks={framework.blocks} />
                <p className="text-xs text-muted-foreground">{framework.note}</p>
              </div>
            )}
            {tab === 'script' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
                  {SCRIPT.map((b) => (
                    <CodeBlock key={b.title} {...b} />
                  ))}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Any site, no build step. Under 12 KB gzip, no dependencies, API on{' '}
                  <Code>window.clicklore</Code>. Options as attributes:{' '}
                  <Code>data-require-consent</Code>, <Code>data-mask-all-text</Code>,{' '}
                  <Code>data-capture-input-values</Code>, <Code>data-host</Code>. Load it once: a
                  second copy warns and stays inactive.
                </p>
              </div>
            )}
          </div>
          <p className="mt-6 text-[13px] text-muted-foreground">
            No project yet?{' '}
            <a
              href={APP_URL}
              className="inline-flex items-center gap-0.5 font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
            >
              Create one in the app
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </a>
          </p>
        </div>
      </Container>
    </section>
  );
}
