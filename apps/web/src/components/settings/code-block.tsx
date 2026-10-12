import { CopyButton } from '@/components/copy-button';
import { cn } from '@/lib/utils';

export function CodeBlock({
  code,
  title,
  className,
}: {
  code: string;
  title?: string;
  className?: string;
}) {
  return (
    <div className={cn('overflow-hidden rounded-md border bg-muted/40', className)}>
      {title && (
        <div className="flex h-8 items-center justify-between border-b px-3 font-mono text-[11px] text-muted-foreground">
          {title}
          <CopyButton value={code} label="Copy code" />
        </div>
      )}
      <div className="relative">
        <pre className="p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
          <code>{code}</code>
        </pre>
        {!title && (
          <CopyButton value={code} label="Copy code" className="absolute top-1.5 right-1.5" />
        )}
      </div>
    </div>
  );
}
