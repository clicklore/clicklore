import { ArrowUpRight } from 'lucide-react';
import { GitHubMark, Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { ButtonLink, Container } from '@/components/ui';
import { APP_URL, GITHUB_URL } from '@/lib/utils';

const NAV = [
  { href: '#product', label: 'Product' },
  { href: '#install', label: 'Install' },
  { href: '#self-host', label: 'Self-host' },
];

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <Container className="flex h-14 items-center gap-6">
        <a href="/" aria-label="Clicklore home" className="rounded-md">
          <Logo className="text-[15px]" />
        </a>
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <a
              key={n.href}
              href={n.href}
              className="rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {n.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <ThemeToggle className="hidden sm:inline-flex" />
          <ButtonLink
            href={GITHUB_URL}
            variant="outline"
            size="sm"
            aria-label="Clicklore on GitHub"
            className="w-8 has-[>svg]:px-0 sm:w-auto sm:has-[>svg]:px-2.5"
          >
            <GitHubMark className="size-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </ButtonLink>
          <ButtonLink href={APP_URL} size="sm">
            Open App
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </ButtonLink>
        </div>
      </Container>
    </header>
  );
}
