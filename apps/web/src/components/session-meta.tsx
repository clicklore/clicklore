import type { SessionRow } from '@clicklore/protocol/api';
import { Bot, Monitor, Smartphone, Tablet } from 'lucide-react';
import { cn } from '@/lib/utils';

export function DeviceIcon({ device, className }: { device: string; className?: string }) {
  const Icon =
    device === 'mobile'
      ? Smartphone
      : device === 'tablet'
        ? Tablet
        : device === 'bot'
          ? Bot
          : Monitor;
  return (
    <Icon
      className={cn('size-3.5 text-muted-foreground', className)}
      aria-label={device || 'unknown device'}
    />
  );
}

/** Converts an ISO-3166 alpha-2 code to a flag emoji. */
export function flag(country: string): string {
  if (!/^[A-Za-z]{2}$/.test(country)) return '';
  return String.fromCodePoint(
    ...[...country.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

export function SessionEnvironment({
  session,
}: {
  session: Pick<SessionRow, 'device' | 'browser' | 'os' | 'country'>;
}) {
  const parts = [session.browser, session.os].filter(Boolean);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <DeviceIcon device={session.device} />
      {parts.join(' · ') || 'Unknown'}
      {session.country && (
        <span title={session.country}>
          {flag(session.country)} {session.country.toUpperCase()}
        </span>
      )}
    </span>
  );
}
