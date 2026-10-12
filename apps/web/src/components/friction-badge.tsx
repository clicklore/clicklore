import type { FrictionCounts, FrictionType } from '@clicklore/protocol/api';
import { FRICTION_META } from '@/components/element-meta';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { EMPTY, formatCompact } from '@/lib/format';

/** Compact friction indicator: total with a per-type breakdown in a tooltip. */
export function FrictionBadge({ friction, total }: { friction: FrictionCounts; total: number }) {
  if (total === 0) return <span className="text-xs text-muted-foreground">{EMPTY}</span>;
  const parts = (Object.keys(FRICTION_META) as FrictionType[]).filter((t) => friction[t] > 0);
  const top = parts.reduce((a, b) => (friction[b] > friction[a] ? b : a), parts[0]!);
  const Icon = FRICTION_META[top].icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A button so keyboard users can focus it and get the breakdown too. */}
        <button
          type="button"
          aria-label={`${formatCompact(total)} friction events: ${parts
            .map((t) => `${formatCompact(friction[t])} ${FRICTION_META[t].label.toLowerCase()}`)
            .join(', ')}`}
          className="relative z-10 inline-flex cursor-default items-center gap-1 rounded-md bg-friction-soft px-1.5 py-0.5 text-xs font-medium text-friction tabular focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Icon className="size-3" aria-hidden="true" />
          {formatCompact(total)}
        </button>
      </TooltipTrigger>
      <TooltipContent side="left" className="text-xs">
        <div className="space-y-0.5">
          {parts.map((t) => (
            <div key={t} className="flex justify-between gap-4">
              <span>{FRICTION_META[t].label}</span>
              <span className="tabular">{formatCompact(friction[t])}</span>
            </div>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
