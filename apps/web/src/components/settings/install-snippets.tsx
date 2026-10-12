'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

/**
 * Install code per stack. `capture` adds input-value capture; it's a switch rather than a second
 * snippet because pasting two script tags installs the SDK twice and doubles every event.
 */
function snippets(
  key: string,
  host: string,
  capture: boolean,
): Record<Tab, { title: string; code: string }[]> {
  const option = capture ? '\n  captureInputValues: true,' : '';
  return {
    script: [
      {
        title: 'index.html, before </head>',
        code: `<script src="${host}/sdk/clicklore.js" data-key="${key}"${capture ? ' data-capture-input-values' : ''} defer></script>`,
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
  host: '${host}',${option}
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
  host="${host}"${capture ? '\n  captureInputValues' : ''}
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
        <Clicklore projectKey="${key}" host="${host}"${capture ? ' captureInputValues' : ''}>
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
  router,${option}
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
      host: '${host}',${option.replace('\n', '\n    ')}
    }),
  ],
};`,
      },
    ],
  };
}

export function InstallSnippets({ projectKey, host }: { projectKey: string; host: string }) {
  const [capture, setCapture] = useState(false);
  const all = snippets(projectKey, host, capture);
  return (
    <Tabs defaultValue="script" className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList
          aria-label="Framework"
          className="h-auto flex-wrap justify-start gap-1 bg-transparent p-0 group-data-[orientation=horizontal]/tabs:h-auto"
        >
          {TABS.map((t) => (
            <TabsTrigger
              key={t.id}
              value={t.id}
              className="h-7 flex-none rounded-md border-0 px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none group-data-[variant=default]/tabs-list:data-[state=active]:shadow-none data-[state=active]:bg-secondary data-[state=active]:text-foreground dark:text-muted-foreground dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-secondary"
            >
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none hover:text-foreground">
          <input
            type="checkbox"
            checked={capture}
            onChange={(e) => setCapture(e.target.checked)}
            className="size-3.5 accent-[var(--ember-strong)]"
          />
          Also record what people type
        </label>
      </div>
      {TABS.map((t) => (
        <TabsContent key={t.id} value={t.id} className="space-y-2.5">
          {all[t.id].map((b) => (
            <CodeBlock key={b.title} title={b.title} code={b.code} />
          ))}
        </TabsContent>
      ))}
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Recording what people type</span> (
        <code className="font-mono">captureInputValues</code>) shows searches and answers on the
        Inputs page. Values are redacted and cut to 300 characters; passwords, payment and
        one-time-code fields are never captured. Leave it off and add{' '}
        <code className="font-mono">data-cl-capture</code> to individual fields instead if you
        prefer.
      </p>
    </Tabs>
  );
}
