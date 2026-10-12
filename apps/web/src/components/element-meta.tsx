import { FRICTION_LABELS } from '@clicklore/protocol';
import type { ElementKind, ElementSummary, FrictionType } from '@clicklore/protocol/api';
import {
  Bug,
  ChevronsUpDown,
  CircleDot,
  ClipboardList,
  Hourglass,
  Link2,
  List,
  type LucideIcon,
  MousePointer2,
  MousePointerBan,
  MousePointerClick,
  PanelTop,
  ServerCrash,
  SquareCheck,
  SquareMenu,
  TextAlignStart,
  TextCursorInput,
  ToggleRight,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const KIND_ICONS: Record<ElementKind, LucideIcon> = {
  button: MousePointerClick,
  link: Link2,
  input: TextCursorInput,
  select: ChevronsUpDown,
  textarea: TextAlignStart,
  checkbox: SquareCheck,
  radio: CircleDot,
  switch: ToggleRight,
  tab: PanelTop,
  menuitem: SquareMenu,
  option: List,
  form: ClipboardList,
  other: MousePointer2,
};

export function KindIcon({ kind, className }: { kind: ElementKind; className?: string }) {
  const Icon = KIND_ICONS[kind] ?? MousePointer2;
  return <Icon className={cn('size-3.5 text-muted-foreground', className)} aria-hidden="true" />;
}

export const FRICTION_META: Record<
  FrictionType,
  { label: string; short: string; icon: LucideIcon; hint: string }
> = {
  rage_click: {
    label: FRICTION_LABELS.rage_click,
    short: 'Rage',
    icon: Zap,
    hint: '3+ rapid clicks in the same spot',
  },
  dead_click: {
    label: FRICTION_LABELS.dead_click,
    short: 'Dead',
    icon: MousePointerBan,
    hint: 'Clicked, but nothing happened',
  },
  error_click: {
    label: FRICTION_LABELS.error_click,
    short: 'Error',
    icon: Bug,
    hint: 'A JavaScript error followed the click',
  },
  failed_action: {
    label: FRICTION_LABELS.failed_action,
    short: 'Failed',
    icon: ServerCrash,
    hint: 'A request started by the click failed',
  },
  slow_interaction: {
    label: FRICTION_LABELS.slow_interaction,
    short: 'Slow',
    icon: Hourglass,
    hint: 'The page took 500ms+ to respond',
  },
  field_error: {
    label: FRICTION_LABELS.field_error,
    short: 'Field',
    icon: TriangleAlert,
    hint: 'Validation error on a form field',
  },
};

/** Per-type colors for charts and swatches: the friction series, then neutrals. */
export const FRICTION_COLORS: Record<FrictionType, string> = {
  rage_click: 'var(--friction)',
  dead_click: 'var(--friction-2)',
  error_click: 'var(--friction-3)',
  failed_action: 'var(--friction-4)',
  slow_interaction: 'var(--chart-2)',
  field_error: 'var(--chart-3)',
};

export function FrictionIcon({ type, className }: { type: FrictionType; className?: string }) {
  const Icon = FRICTION_META[type].icon;
  return <Icon className={cn('size-3.5 text-friction', className)} aria-hidden="true" />;
}

/** Best human name for an element. */
export function elementName(
  e: Pick<ElementSummary, 'label' | 'track' | 'component' | 'href' | 'selector' | 'kind' | 'id'>,
): string {
  return (
    e.label?.trim() ||
    e.track ||
    (e.component ? `<${e.component}>` : null) ||
    e.href ||
    e.selector ||
    `${e.kind} #${e.id}`
  );
}

/** Secondary line: component + source location, or the selector for unannotated elements. */
export function elementOrigin(
  e: Pick<ElementSummary, 'component' | 'source' | 'selector'>,
): string | null {
  if (e.source) return e.component ? `${e.component} · ${e.source}` : e.source;
  return e.selector;
}

export function ElementCell({
  element,
  className,
  showOrigin = true,
  area,
}: {
  element: ElementSummary;
  className?: string;
  showOrigin?: boolean;
  /** AI feature area, shown as a subtle chip after the name */
  area?: string | null;
}) {
  const origin = showOrigin ? elementOrigin(element) : null;
  return (
    <div className={cn('flex min-w-0 items-start gap-2.5', className)}>
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border bg-background">
        <KindIcon kind={element.kind} />
      </span>
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium text-foreground">{elementName(element)}</span>
          {element.track && element.label && (
            <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
              {element.track}
            </span>
          )}
          {area && <AreaChip area={area} />}
        </span>
        {origin && (
          <span className="block truncate font-mono text-[11px] text-muted-foreground">
            {origin}
          </span>
        )}
      </span>
    </div>
  );
}

/** AI feature area chip (e.g. "Billing"). */
export function AreaChip({ area, className }: { area: string; className?: string }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded border border-ember/20 bg-ember-soft/50 px-1 text-[10px] leading-4 text-ember-strong dark:text-ember',
        className,
      )}
    >
      {area}
    </span>
  );
}
