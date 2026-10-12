'use client';

import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import { RotateCw, ServerCrash } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import './globals.css';

/** Replaces the root layout when it fails, so it brings its own html, body and styles. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh font-sans">
        <main className="flex min-h-dvh items-center justify-center px-4">
          <EmptyState
            icon={ServerCrash}
            className="w-full max-w-md"
            title="Something went wrong"
            description={
              <>
                Clicklore hit an unexpected error. Try again, or reload the page.
                {error.digest && (
                  <span className="mt-1 block font-mono text-xs">ref {error.digest}</span>
                )}
              </>
            }
            action={
              <Button size="sm" variant="outline" onClick={reset}>
                <RotateCw />
                Try again
              </Button>
            }
          />
        </main>
      </body>
    </html>
  );
}
