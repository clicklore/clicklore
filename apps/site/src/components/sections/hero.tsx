import { ArrowDown } from 'lucide-react';
import { GitHubMark } from '@/components/logo';
import { DashboardPreview } from '@/components/preview/dashboard-preview';
import { ButtonLink, Code, Container } from '@/components/ui';
import { GITHUB_URL } from '@/lib/utils';

const META = ['Open source', 'AGPL-3.0 server', 'MIT SDKs', '<12 KB gzip', 'ClickHouse + Postgres'];

export function Hero() {
  return (
    <>
      <section className="pt-16 pb-14 sm:pt-24 sm:pb-16">
        <Container>
          <div className="max-w-3xl">
            <h1 className="text-[40px] leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-[56px]">
              Every click has lore.
            </h1>
            <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-pretty text-muted-foreground">
              Open-source behaviour capture for web apps. Who saw it, who clicked it, and where they
              got stuck — traced straight to{' '}
              {/* One unbroken pill; slightly smaller on phones so it fits a 320px column. */}
              <span className="whitespace-nowrap">
                <Code className="inline-block text-[0.74em] leading-normal sm:text-[0.86em]">
                  SettingsPage · src/pages/Settings.tsx:40
                </Code>
                .
              </span>
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href="#install">
                Get started
                <ArrowDown className="size-4" aria-hidden="true" />
              </ButtonLink>
              <ButtonLink href={GITHUB_URL} variant="outline">
                <GitHubMark />
                Self-host on GitHub
              </ButtonLink>
            </div>
            <p className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11.5px] text-muted-foreground">
              {META.map((m, i) => (
                <span key={m} className="inline-flex items-center gap-2">
                  {i > 0 && (
                    <span aria-hidden="true" className="text-muted-foreground/50">
                      ·
                    </span>
                  )}
                  {m}
                </span>
              ))}
            </p>
          </div>
        </Container>
      </section>

      <section
        id="product"
        aria-label="Dashboard preview"
        className="border-y bg-sidebar py-10 sm:py-14"
      >
        <Container>
          <DashboardPreview />
          <p className="mt-3 text-xs text-muted-foreground">
            A sample project in the real dashboard layout. Switch tabs, filter the table, pick a
            friction type or a question.
          </p>
        </Container>
      </section>
    </>
  );
}
