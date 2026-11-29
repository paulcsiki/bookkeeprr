/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { createRef } from 'react';

// A fake `<foliate-view>` whose renderer exposes the paginator getters the
// end-of-book check reads (start / end / viewSize / atEnd). `next()` scrolls by
// `step` px unless the test pins it in place.
let lastInstance: FakeView | null = null;

class FakeView extends HTMLElement {
  book = { dir: 'ltr', toc: [] };
  step = 600;
  renderer = {
    setStyles: () => {},
    setAttribute: () => {},
    start: 0,
    size: 600,
    viewSize: 6000,
    get end(): number {
      return this.start + this.size;
    },
    atEnd: false,
  };
  nextCalls = 0;
  async open() {
    lastInstance = this; // eslint-disable-line @typescript-eslint/no-this-alias
  }
  async goToFraction() {}
  async goTo() {}
  async next() {
    this.nextCalls += 1;
    const r = this.renderer;
    r.start = Math.min(r.viewSize - r.size, r.start + this.step);
  }
  async prev() {}
  close() {}
}

vi.mock('foliate-js/view.js', () => {
  if (!customElements.get('foliate-view')) customElements.define('foliate-view', FakeView);
  return {};
});

import { FoliateSurface, type FoliateNav } from '@/components/reader/FoliateSurface';

async function mount(pageMode: 'scroll' | 'paged') {
  const navRef = createRef<FoliateNav | null>() as React.MutableRefObject<FoliateNav | null>;
  render(
    <FoliateSurface
      fileId={1}
      pageMode={pageMode}
      dir="ltr"
      fontKey={'serif' as never}
      fontSize={18}
      lineH={1.6}
      themeKey="paper"
      resumeFraction={0}
      onRelocate={() => {}}
      onTap={() => {}}
      navRef={navRef}
    />,
  );
  await waitFor(() => expect(lastInstance).toBeTruthy());
  await waitFor(() => expect(navRef.current).toBeTruthy());
  return { nav: navRef.current!, view: lastInstance! };
}

describe('FoliateSurface end of book', () => {
  beforeEach(() => {
    lastInstance = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new ArrayBuffer(4), { status: 200 })),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('scrolled: paginator atEnd near the bottom is not the end while text remains', async () => {
    const { nav, view } = await mount('scroll');
    // Last section, 2 screens from the bottom: foliate's page >= pages - 2.
    view.renderer.start = 4200;
    view.renderer.atEnd = true;
    expect(nav.atEnd()).toBe(false);
    expect(await nav.next()).toBe(true);
    expect(view.renderer.start).toBe(4800);
  });

  it('scrolled: the end is reached once the viewport bottom meets the section end', async () => {
    const { nav, view } = await mount('scroll');
    view.renderer.atEnd = true;
    view.renderer.start = 5399; // 1px short of 5400: within tolerance
    expect(nav.atEnd()).toBe(true);
  });

  it('scrolled: a next() that does not move on the last section reports no progress', async () => {
    const { nav, view } = await mount('scroll');
    view.renderer.atEnd = true;
    view.renderer.start = 4000;
    view.renderer.viewSize = 6000;
    view.step = 0; // foliate refuses to scroll further
    expect(nav.atEnd()).toBe(false);
    expect(await nav.next()).toBe(false);
  });

  it('scrolled: a next() that does not move mid-book is not the end', async () => {
    const { nav, view } = await mount('scroll');
    view.renderer.atEnd = false;
    view.step = 0;
    expect(await nav.next()).toBe(true);
  });

  it('paginated: keeps trusting the paginator atEnd', async () => {
    const { nav, view } = await mount('paged');
    view.renderer.atEnd = true;
    expect(nav.atEnd()).toBe(true);
    view.renderer.atEnd = false;
    expect(nav.atEnd()).toBe(false);
  });
});
