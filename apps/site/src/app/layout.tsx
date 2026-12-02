import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import './globals.css';

// Optional dogfooding: inlined at build time (`next build` with output: 'export'). Unset = no script.
const CLICKLORE_KEY = process.env.NEXT_PUBLIC_CLICKLORE_KEY;
const CLICKLORE_HOST = process.env.NEXT_PUBLIC_CLICKLORE_HOST || 'https://app.clicklore.com';

const description =
  'Open-source behaviour capture for web apps. Who saw it, who clicked it, and where they got stuck — traced straight to the component and source line.';

export const metadata: Metadata = {
  metadataBase: new URL('https://clicklore.com'),
  title: 'Clicklore — Every click has lore.',
  description,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: 'https://clicklore.com',
    siteName: 'Clicklore',
    title: 'Clicklore — Every click has lore.',
    description,
    images: [
      {
        url: '/og.png',
        width: 1200,
        height: 630,
        alt: 'Clicklore — Every click has lore.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Clicklore — Every click has lore.',
    description,
    images: ['/og.png'],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fcfcfd' },
    { media: '(prefers-color-scheme: dark)', color: '#141417' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <head>
        {CLICKLORE_KEY && (
          <script src={`${CLICKLORE_HOST}/sdk/clicklore.js`} data-key={CLICKLORE_KEY} defer />
        )}
      </head>
      <body className="min-h-dvh font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
