import { CopyButton } from '@/components/copy-button';
import { cn } from '@/lib/utils';

const COMMENT = /(^|\s)(\/\/ |# |<!-- ).*$/;

/** One code line with its trailing comment (`// `, `# `, `<!-- `) muted. */
function Line({ text }: { text: string }) {
  const m = COMMENT.exec(text);
  if (!m) return <>{text || ' '}</>;
  const at = m.index + m[1]!.length;
  return (
    <>
      {text.slice(0, at)}
      <span className="text-muted-foreground">{text.slice(at)}</span>
    </>
  );
}

/**
 * A titled code block with a copy button. `copy` overrides what is copied (e.g. a command without
 * its explanatory comments).
 */
export function CodeBlock({
  title,
  code,
  copy,
  lineNumbers = false,
  startLine = 1,
  highlight,
  copyable = true,
  className,
}: {
  title?: string;
  code: string;
  copy?: string;
  lineNumbers?: boolean;
  /** number of the first line, when showing an excerpt */
  startLine?: number;
  /** line number to mark */
  highlight?: number;
  copyable?: boolean;
  className?: string;
}) {
  const lines = code.split('\n').map((text, i) => ({ n: startLine + i, text }));
  return (
    <figure className={cn('min-w-0 overflow-hidden rounded-lg border bg-card', className)}>
      <figcaption className="flex h-9 items-center justify-between gap-3 border-b bg-muted/40 pr-1.5 pl-4">
        <span className="truncate font-mono text-[11px] text-muted-foreground">{title}</span>
        {copyable && <CopyButton value={copy ?? code} showLabel />}
      </figcaption>
      <pre className="overflow-x-auto py-3 font-mono text-[12.5px] leading-5">
        <code className="block min-w-max">
          {lines.map(({ n, text }) => (
            <span
              key={n}
              className={cn(
                'flex px-4',
                highlight === n && 'bg-ember-soft/70 shadow-[inset_2px_0_0_var(--ember)]',
              )}
            >
              {lineNumbers && (
                <span className="mr-4 w-6 shrink-0 text-right text-muted-foreground/60 tabular select-none">
                  {n}
                </span>
              )}
              <span className="whitespace-pre">
                <Line text={text} />
              </span>
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}
