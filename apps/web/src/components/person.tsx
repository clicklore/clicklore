import type { Scalar } from '@clicklore/protocol/api';
import { cn } from '@/lib/utils';

/** Display name for a person: trait name/email, then user id, then a short anonymous id. */
export function personLabel(
  personId: string,
  userId: string | null,
  traits?: Record<string, Scalar>,
): string {
  const name = traits?.name ?? traits?.email;
  if (typeof name === 'string' && name) return name;
  if (userId) return userId;
  return `Anonymous ${personId.slice(0, 6)}`;
}

export function PersonAvatar({
  seed,
  identified,
  className,
}: {
  seed: string;
  identified: boolean;
  className?: string;
}) {
  // Deterministic hue from the id so the same person keeps the same color.
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold',
        !identified && 'border border-dashed bg-transparent text-muted-foreground',
        className,
      )}
      style={
        identified
          ? { background: `oklch(0.9 0.05 ${h})`, color: `oklch(0.38 0.08 ${h})` }
          : undefined
      }
    >
      {identified
        ? seed
            .replace(/[^a-z0-9]/gi, '')
            .charAt(0)
            .toUpperCase() || '?'
        : '?'}
    </span>
  );
}

export function PersonName({
  personId,
  userId,
  traits,
  className,
}: {
  personId: string;
  userId: string | null;
  traits?: Record<string, Scalar>;
  className?: string;
}) {
  const label = personLabel(personId, userId, traits);
  const secondary = userId && label !== userId ? userId : null;
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <PersonAvatar seed={label} identified={userId !== null} />
      <span className="min-w-0">
        <span className={cn('block truncate', !userId && 'text-muted-foreground')}>{label}</span>
        {secondary && (
          <span className="block truncate font-mono text-[11px] text-muted-foreground">
            {secondary}
          </span>
        )}
      </span>
    </span>
  );
}
