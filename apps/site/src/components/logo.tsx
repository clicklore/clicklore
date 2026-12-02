import { cn } from '@/lib/utils';

/** Clicklore mark: a cursor with a click spark, in the brand ember (same paths as apps/web). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('size-5 shrink-0 text-ember', className)}
    >
      <path
        d="M9 8.2v12.4c0 .5.6.8 1 .4l2.6-2.5 2 4.3c.2.4.6.5 1 .4l1.3-.6c.4-.2.5-.6.4-1l-2-4.3 3.6-.3c.5 0 .7-.6.4-1L10 7.8c-.4-.3-1-.1-1 .4Z"
        fill="currentColor"
      />
      <path
        d="M8.4 2.6v2.6M2.6 8.4h2.6M4.2 4.2l1.9 1.9M13.9 4.1l-1.6 1.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.85"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className="font-semibold tracking-tight text-foreground">Clicklore</span>
    </span>
  );
}

/** GitHub mark (lucide ships no brand icons). */
export function GitHubMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn('size-4 shrink-0', className)}
    >
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.6-2.67-.31-5.47-1.34-5.47-5.94 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22v3.29c0 .32.21.7.82.58A12 12 0 0 0 12 .3" />
    </svg>
  );
}
