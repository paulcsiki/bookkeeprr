'use client';

import { useState, type ReactNode } from 'react';
import { THEMES, type Mode, type ThemeCls } from './data';
import { Nav } from './Nav';
import { ContentTypes, HowItWorks, Reader, Suwayomi } from './Sections';
import { Apps } from './Devices';
import { Closing, Everything, Faq, Footer, SelfHost } from './More';
import { Demo } from './Demo';

/** The redesigned home page. `hero` is the server-rendered hero section. */
export function HomePage({
  hero
}: {
  hero: ReactNode;
}) {
  const [mode, setMode] = useState<Mode>('dark');
  const [theme, setTheme] = useState<ThemeCls>('theme-violet');

  // Shiro is dark-only and Sumi light-only, as in the app's Appearance dialog.
  const pickTheme = (t: ThemeCls) => {
    const forced = THEMES.find(x => x.cls === t)?.mode;
    if (forced) setMode(forced);
    setTheme(t);
  };
  const toggleMode = () => {
    const next: Mode = mode === 'dark' ? 'light' : 'dark';
    const forced = THEMES.find(x => x.cls === theme)?.mode;
    if (forced && forced !== next) setTheme('theme-violet');
    setMode(next);
  };
  return <div data-home-root className={`bk-home ${theme} relative min-h-screen w-full flex-1 overflow-x-clip`} data-mode={mode}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>
      <Nav mode={mode} onToggleMode={toggleMode} />
      <main id="main">
        {hero}
        <Demo />
        <ContentTypes />
        <HowItWorks />
        <Suwayomi />
        <Reader />
        <Apps />
        <Everything theme={theme} mode={mode} onTheme={pickTheme} onToggleMode={toggleMode} />
        <SelfHost />
        <Faq />
        <Closing />
      </main>
      <Footer />
    </div>;
}
