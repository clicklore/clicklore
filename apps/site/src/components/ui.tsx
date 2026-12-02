import { cn } from '@/lib/utils';

const VARIANTS = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
  outline:
    'border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50',
  ghost:
    'text-muted-foreground hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
} as const;

const SIZES = {
  sm: 'h-8 gap-1.5 px-3 text-[13px] has-[>svg]:px-2.5',
  md: 'h-9 gap-2 px-4 text-sm has-[>svg]:px-3',
} as const;

/** An anchor styled like apps/web's Button (same variants, same radii). */
export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...rest
}: React.ComponentProps<'a'> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}) {
  const external = href?.startsWith('http');
  return (
    <a
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener' } : {})}
      {...rest}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {children}
    </a>
  );
}

/** Section heading block: quiet label, title, lede. */
export function SectionHeading({
  label,
  title,
  children,
  className,
}: {
  label: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('max-w-2xl', className)}>
      <p className="text-[13px] font-medium text-ember-strong dark:text-ember">{label}</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-balance sm:text-[28px] sm:leading-9">
        {title}
      </h2>
      {children && (
        <div className="mt-3 text-[15px] leading-relaxed text-pretty text-muted-foreground">
          {children}
        </div>
      )}
    </div>
  );
}

export function Container({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn('mx-auto w-full max-w-6xl px-5 sm:px-6', className)}>{children}</div>;
}

/** Inline code: mono marks something you can paste back into your code. */
export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <code
      className={cn(
        'rounded-[4px] bg-muted px-1 py-px font-mono text-[0.86em] text-foreground',
        className,
      )}
    >
      {children}
    </code>
  );
}
