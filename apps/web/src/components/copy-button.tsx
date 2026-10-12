'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable (insecure context); nothing sensible to do.
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? 'xs' : 'icon-xs'}
      onClick={copy}
      aria-label={label}
      className={cn('text-muted-foreground hover:text-foreground', className)}
    >
      {copied ? <Check className="text-usage" /> : <Copy />}
      {showLabel && (copied ? 'Copied' : label)}
    </Button>
  );
}
