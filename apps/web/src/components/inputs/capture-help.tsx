import { ShieldCheck, TextCursorInput } from 'lucide-react';
import { CodeBlock } from '@/components/settings/code-block';

const NEVER_CAPTURED = [
  'Passwords',
  'Payment fields (card number, CVC, expiry)',
  'One-time codes',
  'Fields inside data-cl-mask or data-cl-ignore',
];

/** Empty state for the Inputs page: what input capture is and how to turn it on. */
export function CaptureHelp({ projectKey, host }: { projectKey: string; host: string }) {
  return (
    <section className="rounded-lg border border-dashed p-6">
      <div className="mx-auto max-w-2xl">
        <span className="mb-3 grid size-9 place-items-center rounded-full bg-muted">
          <TextCursorInput className="size-4 text-muted-foreground" />
        </span>
        <h2 className="text-sm font-medium">No input values captured yet</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Clicklore can record what people type (search queries, answers, filter values) so you can
          see what they look for and group it with AI. It&apos;s off by default. Turn it on for the
          whole app, or only for specific fields with the{' '}
          <code className="font-mono text-xs">data-cl-capture</code> attribute.
        </p>

        <div className="mt-5 space-y-2.5">
          <CodeBlock
            title="React / Next.js"
            code={`<ClickloreProvider projectKey="${projectKey}" host="${host}" captureInputValues>`}
          />
          <CodeBlock
            title="Script tag"
            code={`<script src="${host}/sdk/clicklore.js" data-key="${projectKey}" data-capture-input-values defer></script>`}
          />
          <CodeBlock
            title="Only some fields"
            code={'<input type="search" name="q" data-cl-capture />'}
          />
        </div>

        <div className="mt-5 flex gap-3 rounded-md bg-muted/50 p-3 text-[13px]">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-usage" />
          <div>
            <p className="font-medium">Never captured, whatever the settings</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
              {NEVER_CAPTURED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="mt-2 text-muted-foreground">
              Values are redacted before they leave the browser (emails, long numbers, ids and
              tokens become placeholders) and cut to 300 characters. Values are saved when a field
              is committed (on change, blur or Enter), not on every keystroke.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
