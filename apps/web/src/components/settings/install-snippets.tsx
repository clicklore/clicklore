'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { CodeBlock } from './code-block';

type Tab = 'script' | 'npm' | 'react' | 'next' | 'vue' | 'angular';

const TABS: { id: Tab; label: string }[] = [
  { id: 'script', label: 'Script tag' },
  { id: 'npm', label: 'npm' },
  { id: 'react', label: 'React' },
  { id: 'next', label: 'Next.js' },
  { id: 'vue', label: 'Vue' },
  { id: 'angular', label: 'Angular' },
];

function snippets(key: string, host: string): Record<Tab, { title: string; code: string }[]> {
  return {
    script: [
      {
        title: 'index.html, before </head>',
        code: `<script src="${host}/sdk/clicklore.js" data-key="${key}" defer></script>

<!-- optional: also record what people type (see note below) -->
<script src="${host}/sdk/clicklore.js" data-key="${key}" data-capture-input-values defer></script>`,
      },
      {
        title: 'after login (optional)',
        code: `clicklore.identify(user.id, { email: user.email, plan: user.plan });`,
      },
    ],
    npm: [
      { title: 'terminal', code: 'npm i @clicklore/browser' },
      {
        title: 'main.ts',
        code: `import { identify, init } from '@clicklore/browser';

init({
  projectKey: '${key}',
  host: '${host}',
  captureInputValues: true, // optional, see the note below
});
// after login:
identify(user.id, { email: user.email });`,
      },
    ],
    react: [
      { title: 'terminal', code: 'npm i @clicklore/react\nnpm i -D @clicklore/annotate' },
      {
        title: 'main.tsx',
        code: `import { ClickloreProvider } from '@clicklore/react';

<ClickloreProvider
  projectKey="${key}"
  host="${host}"
  captureInputValues // optional, see the note below
  user={user && { id: user.id, traits: { email: user.email } }}
>
  <App />
</ClickloreProvider>`,
      },
      {
        title: 'vite.config.ts (component and file names for every click)',
        code: `import { clickloreAnnotate } from '@clicklore/annotate/vite';

export default defineConfig({ plugins: [clickloreAnnotate(), react()] });`,
      },
    ],
    next: [
      { title: 'terminal', code: 'npm i @clicklore/react\nnpm i -D @clicklore/annotate' },
      {
        title: 'app/layout.tsx',
        code: `import { Clicklore } from '@clicklore/react/next';

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        {/* captureInputValues is optional, see the note below */}
        <Clicklore projectKey="${key}" host="${host}" captureInputValues>
          {children}
        </Clicklore>
      </body>
    </html>
  );
}`,
      },
      {
        title: 'next.config.ts',
        code: `import { withClicklore } from '@clicklore/annotate/next';

export default withClicklore({ /* your config */ });`,
      },
    ],
    vue: [
      { title: 'terminal', code: 'npm i @clicklore/vue\nnpm i -D @clicklore/annotate' },
      {
        title: 'main.ts',
        code: `import { ClicklorePlugin } from '@clicklore/vue';

app.use(ClicklorePlugin, {
  projectKey: '${key}',
  host: '${host}',
  router,
  captureInputValues: true, // optional, see the note below
});`,
      },
    ],
    angular: [
      { title: 'terminal', code: 'npm i @clicklore/angular' },
      {
        title: 'app.config.ts',
        code: `import { provideClicklore } from '@clicklore/angular';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideClicklore({
      projectKey: '${key}',
      host: '${host}',
      captureInputValues: true, // optional, see the note below
    }),
  ],
};`,
      },
    ],
  };
}

export function InstallSnippets({ projectKey, host }: { projectKey: string; host: string }) {
  const [tab, setTab] = useState<Tab>('script');
  const blocks = snippets(projectKey, host)[tab];
  return (
    <div>
      <div role="tablist" aria-label="Framework" className="mb-3 flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
              tab === t.id && 'bg-secondary text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="space-y-2.5">
        {blocks.map((b) => (
          <CodeBlock key={b.title} title={b.title} code={b.code} />
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">captureInputValues</span> records what people
        type (redacted, max 300 characters) so you can see searches and answers on the Inputs page.
        Passwords, payment and one-time-code fields are never captured. Leave it off and add{' '}
        <code className="font-mono">data-cl-capture</code> to individual fields instead if you
        prefer.
      </p>
    </div>
  );
}
