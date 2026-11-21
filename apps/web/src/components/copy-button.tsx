'use client';

import { Check, Copy, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type State = 'idle' | 'copied' | 'failed';

/**
 * `navigator.clipboard` only exists on secure origins (https or localhost), so a first test at
 * http://<ip>:<port> falls back to a selected textarea and `execCommand('copy')`.
 */
async function writeClipboard(value: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // permission denied or document not focused: try the fallback
    }
  }
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.opacity = '0';
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  active?.focus();
  return copied;
}

export function CopyButton({
  value,
  label = 'Copy',
  className,
  showLabel = false,
}: {
  value: string;
  label?: string;
  className?: string;
  showLabel?: boolean;
}) {
  const [state, setState] = useState<State>('idle');

  async function copy() {
    const ok = await writeClipboard(value);
    setState(ok ? 'copied' : 'failed');
    if (!ok) {
      toast.error("Couldn't copy to the clipboard", {
        description: 'Your browser blocked it. Select the text and copy it by hand.',
      });
    }
    setTimeout(() => setState('idle'), ok ? 1500 : 3000);
  }

  const text = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label;
  return (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? 'xs' : 'icon-xs'}
      onClick={copy}
      aria-label={state === 'idle' ? label : text}
      title={state === 'failed' ? 'Copy failed: select the text and copy it by hand' : undefined}
      className={cn('text-muted-foreground hover:text-foreground', className)}
    >
      {state === 'copied' ? (
        <Check className="text-usage" />
      ) : state === 'failed' ? (
        <X className="text-friction" />
      ) : (
        <Copy />
      )}
      {showLabel && text}
      <span className="sr-only" aria-live="polite">
        {state === 'idle' ? '' : text}
      </span>
    </Button>
  );
}
