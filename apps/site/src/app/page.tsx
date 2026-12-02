import { Header } from '@/components/header';
import { Closing, Footer } from '@/components/sections/footer';
import { Hero } from '@/components/sections/hero';
import { Identity } from '@/components/sections/identity';
import { Install } from '@/components/sections/install';
import { OpenSource } from '@/components/sections/open-source';
import { Usage } from '@/components/sections/usage';

export default function Home() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Identity />
        <Usage />
        <Install />
        <OpenSource />
        <Closing />
      </main>
      <Footer />
    </>
  );
}
