'use client';

import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';
import { ServerNowProvider } from '@/components/time';
import { TooltipProvider } from '@/components/ui/tooltip';

export function Providers({
  serverNow,
  children,
}: {
  /** when the server rendered this page, for hydration-safe relative times */
  serverNow: number;
  children: React.ReactNode;
}) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <ServerNowProvider value={serverNow}>
        <TooltipProvider delayDuration={250}>
          {children}
          <Toaster position="bottom-right" toastOptions={{ className: 'text-sm' }} />
        </TooltipProvider>
      </ServerNowProvider>
    </ThemeProvider>
  );
}
