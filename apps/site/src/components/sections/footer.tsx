import { ArrowUpRight } from 'lucide-react';
import { GitHubMark, Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { ButtonLink, Container } from '@/components/ui';
import { APP_URL, GITHUB_URL, NPM_URL } from '@/lib/utils';

export function Closing() {
  return (
    <section className="border-b py-16 sm:py-20">
      <Container className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h2 className="text-2xl font-semibold tracking-tight text-balance">
            See what people do with what you ship.
          </h2>
          <p className="mt-2 text-[15px] text-muted-foreground">
            Start on the hosted app, or run it on your own server.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={APP_URL}>
            Open App
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </ButtonLink>
          <ButtonLink href={GITHUB_URL} variant="outline">
            <GitHubMark />
            Self-host on GitHub
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}

const COLUMNS: { title: string; links: { href: string; label: string; mono?: boolean }[] }[] = [
  {
    title: 'Product',
    links: [
      { href: APP_URL, label: 'app.clicklore.com' },
      { href: '#product', label: 'Dashboard' },
      { href: '#install', label: 'Install' },
      { href: '#self-host', label: 'Self-host' },
    ],
  },
  {
    title: 'For agents',
    links: [
      { href: '/install.md', label: '/install.md', mono: true },
      { href: '/llms.txt', label: '/llms.txt', mono: true },
    ],
  },
  {
    title: 'Source',
    links: [
      { href: GITHUB_URL, label: 'GitHub' },
      { href: `${GITHUB_URL}/blob/main/docs/architecture.md`, label: 'Architecture' },
      { href: `${GITHUB_URL}/blob/main/docs/self-hosting.md`, label: 'Self-hosting guide' },
      { href: NPM_URL, label: '@clicklore/* on npm', mono: true },
    ],
  },
];

export function Footer() {
  return (
    <footer className="py-12">
      <Container>
        <div className="grid grid-cols-1 gap-10 md:grid-cols-[1fr_auto]">
          <div className="max-w-xs">
            <Logo />
            <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
              Behaviour capture for web apps: features used and ignored, people, and friction, tied
              to your code.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 sm:gap-14">
            {COLUMNS.map((c) => (
              <div key={c.title}>
                <h3 className="text-xs font-medium text-muted-foreground">{c.title}</h3>
                <ul className="mt-3 space-y-2">
                  {c.links.map((l) => (
                    <li key={l.href}>
                      <a
                        href={l.href}
                        {...(l.href.startsWith('http')
                          ? { target: '_blank', rel: 'noopener' }
                          : {})}
                        className={
                          l.mono
                            ? 'font-mono text-xs text-foreground/85 hover:text-foreground'
                            : 'text-[13px] text-foreground/85 hover:text-foreground'
                        }
                      >
                        {l.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-4 border-t pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            Server and dashboard: AGPL-3.0. SDKs and build plugins: MIT. Installing the SDK never
            places your app under the AGPL.
          </p>
          <ThemeToggle />
        </div>
      </Container>
    </footer>
  );
}
