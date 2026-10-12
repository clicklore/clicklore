import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 text-center">
      <Logo className="text-lg" />
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm text-muted-foreground">
          Nobody clicked their way here before. Including you, probably.
        </p>
      </div>
      <Button asChild size="sm" variant="outline">
        <Link href="/">Go home</Link>
      </Button>
    </main>
  );
}
