import type { ElementSummary } from '@clicklore/protocol/api';
import { CopyButton } from '@/components/copy-button';
import { elementName, KindIcon } from '@/components/element-meta';
import { PageHeader } from '@/components/page-header';

/** Detail page header for an element: kind icon and name, then badges and its source location. */
export function ElementHeader({
  element: el,
  badges,
  actions,
}: {
  element: ElementSummary;
  /** shown before the source location */
  badges?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <PageHeader
      title={
        <span className="flex items-center gap-2.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-md border bg-card">
            <KindIcon kind={el.kind} className="size-4" />
          </span>
          <span className="truncate">{elementName(el)}</span>
        </span>
      }
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {badges}
          {el.source ? (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs">
              {el.component && <span className="text-foreground">{el.component}</span>}
              <span className="truncate">{el.source}</span>
              <CopyButton value={el.source} label="Copy source path" />
            </span>
          ) : (
            el.selector && <span className="truncate font-mono text-xs">{el.selector}</span>
          )}
        </span>
      }
      actions={actions}
    />
  );
}
