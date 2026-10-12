import { cn } from '@/lib/utils';

/** Clicklore mark: a cursor with a click spark, in the brand ember. */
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
