// Visual and stability checks for the redesigned home page (see playwright.config.ts).
import { expect, test, type Browser, type Page } from './pw';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join(import.meta.dirname, '__screenshots__');
fs.mkdirSync(SHOTS, { recursive: true });

type Box = { x: number; y: number; w: number; h: number };
const WIDTHS = {
  1440: { width: 1440, height: 900 },
  390: { width: 390, height: 844 },
} as const;
// Moments (ms after play) that cover every demo page: dialog, typing, configure
// sheet, series hydrating, volumes downloading, Activity (twice), back on the series.
const MOMENTS = [2200, 4400, 7400, 12500, 16000, 21000, 26000, 33500];

/** Collects console errors and uncaught page errors for the test. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

async function open(browser: Browser, width: keyof typeof WIDTHS, opts: { reducedMotion?: 'reduce' } = {}) {
  const ctx = await browser.newContext({
    viewport: WIDTHS[width],
    deviceScaleFactor: width === 390 ? 2 : 1,
    isMobile: width === 390,
    hasTouch: width === 390,
    reducedMotion: opts.reducedMotion ?? 'no-preference',
  });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/');
  await page.waitForSelector('[data-home-root]');
  return { ctx, page, errors };
}

/** Scrolls through the page so every once-only reveal fires, then returns to the top. */
async function revealAll(page: Page) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = page.viewportSize()!.height;
  for (let y = 0; y < h; y += Math.round(vh * 0.6)) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(140);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(900);
}

async function setMode(page: Page, mode: 'dark' | 'light') {
  const now = await page.getAttribute('[data-home-root]', 'data-mode');
  if (now !== mode) {
    await page.getByRole('button', { name: mode === 'light' ? 'Switch to light mode' : 'Switch to dark mode' }).click();
    await expect(page.locator('[data-home-root]')).toHaveAttribute('data-mode', mode);
    await page.waitForTimeout(700); // accent + background tween
  }
}

/** Document-relative boxes of the elements that must never move while the demo plays. */
async function stableBoxes(page: Page): Promise<Record<string, Box | null>> {
  // Let the intended page transition (bk-fade) finish so we never sample mid-animation.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => {
            const t = (a.effect as KeyframeEffect | null)?.target as Node | null;
            return !!t && !!document.querySelector('#demo')?.contains(t) && a.effect?.getComputedTiming().iterations !== Infinity;
          })
          .map((a) => a.finished.catch(() => undefined)),
      ),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]),
  );
  return page.evaluate(() => {
    const box = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const q = (n: number) => Math.round(n * 100) / 100;
      return { x: q(r.left + window.scrollX), y: q(r.top + window.scrollY), w: q(r.width), h: q(r.height) };
    };
    const demo = document.querySelector('#demo');
    const tiles = demo ? [...demo.querySelectorAll('[data-tile]')] : [];
    const rows = demo ? [...demo.querySelectorAll('[data-activity-row]')] : [];
    const fold = [...document.querySelectorAll('#apps button')].find((b) => /^(Fold|Unfold)$/.test(b.textContent?.trim() ?? ''));
    return {
      section: box(demo),
      app: box(document.querySelector('[data-demo-app]')),
      steps: box(document.querySelector('[data-demo-steps]')),
      firstTile: box(tiles[0]),
      lastTile: box(tiles[tiles.length - 1]),
      firstRow: box(rows[0]),
      lastRow: box(rows[rows.length - 1]),
      foldButton: box(fold),
      deviceStage: box(document.querySelector('[data-device-stage]')),
    };
  });
}

type BadgeCheck = { checked: number; inDemo: number; bad: string[] };

/**
 * Checks every rendered tile badge against its tile's box. Returns how many
 * badges were checked (in total and inside the demo app box), so callers can
 * assert the check actually ran, plus every badge that spills out.
 */
async function badgesOutsideTiles(page: Page): Promise<BadgeCheck> {
  return page.evaluate(() => {
    const bad: string[] = [];
    let checked = 0;
    let inDemo = 0;
    for (const b of document.querySelectorAll('[data-tile-badge]')) {
      const tile = b.closest('[data-tile]');
      const br = b.getBoundingClientRect();
      if (br.width === 0 && br.height === 0) continue; // not rendered
      checked++;
      if (b.closest('[data-demo-app]')) inDemo++;
      if (!tile) {
        bad.push(`badge without tile: ${b.textContent}`);
        continue;
      }
      const tr = tile.getBoundingClientRect();
      const e = 0.5;
      if (br.left < tr.left - e || br.top < tr.top - e || br.right > tr.right + e || br.bottom > tr.bottom + e) {
        bad.push(
          `"${(b.textContent ?? '').trim()}" badge [${br.left.toFixed(1)},${br.top.toFixed(1)},${br.right.toFixed(1)},${br.bottom.toFixed(1)}] tile [${tr.left.toFixed(1)},${tr.top.toFixed(1)},${tr.right.toFixed(1)},${tr.bottom.toFixed(1)}]`,
        );
      }
    }
    return { checked, inDemo, bad };
  });
}

/** Keys of `stableBoxes` that must exist in every demo and fold frame. */
const ALWAYS_PRESENT = ['section', 'app', 'steps', 'deviceStage', 'foldButton'];

/**
 * Every box must match across frames. Keys in `scrolls` belong to content the
 * phone screen scrolls on purpose (the series page scrolls down to the volumes
 * and back, as in the approved design), so only their x and size must match.
 */
function expectSameBoxes(frames: Record<string, Box | null>[], scrolls: string[] = [], always: string[] = ALWAYS_PRESENT) {
  // Elements that are on the page the whole time must be found in every frame;
  // one that appears or disappears between frames is a failure, not a skip.
  for (const k of always) {
    frames.forEach((f, i) => expect.soft(f[k], `${k} missing in frame ${i}`).not.toBeNull());
  }
  const keys = Object.keys(frames[0] ?? {});
  for (const k of keys) {
    const pick = (b: Box) => (scrolls.includes(k) ? { x: b.x, w: b.w, h: b.h } : b);
    const seen = frames.map((f) => f[k]).filter((b): b is Box => b != null).map(pick);
    for (const b of seen) {
      expect.soft(b, `${k} box moved between demo frames`).toEqual(seen[0]);
    }
  }
}

function writeMetrics(name: string, data: unknown) {
  fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify(data, null, 2));
}

for (const width of [1440, 390] as const) {
  for (const mode of ['dark', 'light'] as const) {
    test(`full page ${width} ${mode}`, async ({ browser }) => {
      const { ctx, page, errors } = await open(browser, width);
      await setMode(page, mode);
      await revealAll(page);
      await page.screenshot({ path: path.join(SHOTS, `full-${width}-${mode}.png`), fullPage: true });
      // one screenshot per section, for the side-by-side comparison with the design
      // the sticky nav would cover the top of each section shot
      await page.addStyleTag({ content: '[data-home-root] > header { visibility: hidden !important; }' });
      const sections = await page.locator('main > section, main > div > section, footer').all();
      let i = 0;
      for (const s of sections) {
        const id = (await s.getAttribute('id')) ?? (await s.getAttribute('aria-labelledby')) ?? 'section';
        await s.scrollIntoViewIfNeeded();
        await page.waitForTimeout(250);
        await s.screenshot({ path: path.join(SHOTS, `section-${width}-${mode}-${String(i++).padStart(2, '0')}-${id}.png`) });
      }
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test(`demo frames ${width}`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, width);
    await revealAll(page);
    // Show the foldable so its Fold button is on the page while the demo plays.
    await page.locator('#apps [role="tab"]', { hasText: 'Foldable' }).click();
    await page.waitForTimeout(600);
    // On the phone width an element screenshot scrolls the page back to the top
    // (mobile emulation), which pauses the demo; frame the steps + phone in the
    // viewport there instead.
    const anchor = width === 390 ? '[data-demo-steps]' : '#demo';
    const frame = () =>
      page.locator(anchor).evaluate((el) => {
        el.scrollIntoView({ block: 'start', behavior: 'instant' });
        window.scrollBy({ top: -72, behavior: 'instant' }); // clear the sticky nav
      });
    await frame();
    await page.waitForTimeout(400);
    const frames: Record<string, Box | null>[] = [await stableBoxes(page)];
    const badBadges: string[] = [];
    let badgesChecked = 0;
    let demoBadgesChecked = 0; // web volume tiles at 1440, phone volume tiles at 390
    await page.evaluate(() => window.dispatchEvent(new Event('bk-demo-play')));
    const start = Date.now();
    for (const [i, ms] of MOMENTS.entries()) {
      const wait = ms - (Date.now() - start);
      if (wait > 0) await page.waitForTimeout(wait);
      const shot = path.join(SHOTS, `demo-${width}-${i + 1}-${ms}ms.png`);
      if (width === 390) await page.screenshot({ path: shot });
      else await page.locator('#demo').screenshot({ path: shot });
      await frame();
      frames.push(await stableBoxes(page));
      const badges = await badgesOutsideTiles(page);
      badgesChecked += badges.checked;
      demoBadgesChecked += badges.inDemo;
      badBadges.push(...badges.bad.map((b) => `${ms}ms ${b}`));
    }
    writeMetrics(`demo-boxes-${width}`, frames);
    expectSameBoxes(frames, width === 390 ? ['firstTile', 'lastTile'] : []);
    expect(frames.some((f) => f.firstTile), 'tiles appear in some frame').toBe(true);
    expect(frames.some((f) => f.firstRow), 'Activity rows appear in some frame').toBe(true);
    expect(frames.every((f) => f.foldButton), 'Fold button present in every frame').toBe(true);
    expect(badgesChecked, 'tile badges checked').toBeGreaterThan(0);
    expect(demoBadgesChecked, `demo ${width === 390 ? 'phone' : 'web'} tile badges checked`).toBeGreaterThan(0);
    expect(badBadges).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`foldable ${width}`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, width);
    await revealAll(page);
    await page.locator('#apps [role="tab"]', { hasText: 'Foldable' }).click();
    const stage = page.locator('[data-device-stage]');
    await stage.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForTimeout(900);
    const fold = page.locator('#apps button').filter({ hasText: /^(Fold|Unfold)$/ });
    const boxes = [await stableBoxes(page)];
    await page.locator('#apps').screenshot({ path: path.join(SHOTS, `fold-${width}-unfolded.png`) });
    await fold.click();
    await expect(fold).toHaveText(/Unfold/);
    await page.waitForTimeout(1000);
    boxes.push(await stableBoxes(page));
    await page.locator('#apps').screenshot({ path: path.join(SHOTS, `fold-${width}-folded.png`) });
    await fold.click();
    await expect(fold).toHaveText(/Fold/);
    await page.waitForTimeout(1000);
    boxes.push(await stableBoxes(page));
    writeMetrics(`fold-boxes-${width}`, boxes);
    for (const b of boxes) {
      expect.soft(b.foldButton, 'Fold button moved').toEqual(boxes[0]!.foldButton);
      expect.soft(b.deviceStage, 'device stage resized').toEqual(boxes[0]!.deviceStage);
    }
    for (const b of boxes) {
      for (const k of ['foldButton', 'deviceStage']) expect.soft(b[k], `${k} missing`).not.toBeNull();
    }
    const badges = await badgesOutsideTiles(page);
    expect(badges.checked, 'tile badges checked').toBeGreaterThan(0);
    expect(badges.bad).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('reduced motion: no running animations, end states shown', async ({ browser }) => {
  for (const width of [1440, 390] as const) {
    const { ctx, page, errors } = await open(browser, width, { reducedMotion: 'reduce' });
    await revealAll(page);
    await page.locator('#apps [role="tab"]', { hasText: 'Foldable' }).click();
    await page.locator('#demo').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page.waitForTimeout(1200);
    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => {
          const t = (a.effect as KeyframeEffect | null)?.target as Element | null;
          const name = 'animationName' in a ? (a as CSSAnimation).animationName : 'transitionProperty' in a ? `transition:${(a as CSSTransition).transitionProperty}` : 'web-animation';
          return `${name} on <${t?.tagName.toLowerCase()} class="${t?.getAttribute('class') ?? ''}">`;
        }),
    );
    writeMetrics(`reduced-running-${width}`, running);
    expect(running).toEqual([]);
    // The demo shows its end state.
    await expect(page.locator('#demo').getByRole('button', { name: 'Animation off (reduced motion)' })).toBeDisabled();
    await expect(page.locator('#demo').getByRole('button', { name: /Play again|Restart/ })).toHaveCount(0);
    const hidden = await page.evaluate(() => [...document.querySelectorAll('.rv')].filter((e) => getComputedStyle(e).opacity !== '1').length);
    expect(hidden, 'reveal blocks left hidden').toBe(0);
    await page.locator('#demo').screenshot({ path: path.join(SHOTS, `reduced-demo-${width}.png`) });
    await page.screenshot({ path: path.join(SHOTS, `reduced-full-${width}.png`), fullPage: true });
    expect(errors).toEqual([]);
    await ctx.close();
  }
});

for (const width of [320, 360, 768, 1024] as const) {
  test(`no horizontal scroll at ${width}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto('/');
    await revealAll(page);
    const results: { state: string; scrollWidth: number; innerWidth: number }[] = [];
    const measure = async (state: string) =>
      results.push({ state, ...(await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))) });
    await measure('initial');
    const clipped = async (state: string) => {
      const bad = await page.evaluate(() => {
        const iw = window.innerWidth;
        const root = document.querySelector('[data-home-root]')!;
        const out: string[] = [];
        for (const el of root.querySelectorAll('*')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= iw + 0.5) continue;
          // skip anything inside a scaled demo / device frame, or inside an overflow clipper that is itself in the viewport
          let skip = !!el.closest('[data-demo-app], [data-device-stage]');
          for (let p = el.parentElement; p && p !== root && !skip; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (p.tagName !== 'SECTION' && /hidden|clip|auto|scroll/.test(cs.overflowX) && p.getBoundingClientRect().right <= iw + 0.5) skip = true;
          }
          if (!skip) out.push(`${el.tagName}.${String(el.getAttribute('class')).slice(0, 60)} right=${r.right.toFixed(1)}`);
        }
        return out.slice(0, 10);
      });
      expect.soft(bad, `clipped elements: ${state}`).toEqual([]);
    };
    await clipped('initial');
    for (const tab of await page.locator('#apps [role="tab"]').all()) {
      await tab.click();
      await page.waitForTimeout(600);
      await measure(`device ${(await tab.textContent())?.trim()}`);
      await clipped(`device ${(await tab.textContent())?.trim()}`);
    }
    await page.evaluate(() => window.dispatchEvent(new Event('bk-demo-play')));
    await page.waitForTimeout(13000);
    await measure('demo playing');
    await clipped('demo playing');
    await page.screenshot({ path: path.join(SHOTS, `full-${width}-dark.png`), fullPage: true });
    writeMetrics(`overflow-${width}`, results);
    for (const r of results) expect.soft(r.scrollWidth, r.state).toBeLessThanOrEqual(r.innerWidth);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('looping decorations are silent; one main and one h1', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, 1440);
  await revealAll(page);
  await page.waitForTimeout(13000); // past the hero toast
  const loops = ['section[aria-labelledby="hero-title"]', 'section[aria-labelledby="how-title"]', 'section[aria-labelledby="sw-title"]'];
  for (const sel of loops) {
    await expect(page.locator(sel)).toHaveCount(1);
    const live = await page.locator(sel).evaluate((el) => [...el.querySelectorAll('[aria-live], [role="status"], [role="alert"]')].map((n) => n.outerHTML.slice(0, 120)));
    expect(live, sel).toEqual([]);
  }
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveCount(1);
  // The body follows the mode, so overscroll never shows the dark page in light mode.
  const bodyBg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const rootBg = () => page.locator('[data-home-root]').evaluate((el) => getComputedStyle(el).backgroundColor);
  await setMode(page, 'light');
  expect(await bodyBg()).toBe(await rootBg());
  await setMode(page, 'dark');
  expect(await bodyBg()).toBe(await rootBg());
  expect(errors).toEqual([]);
  await ctx.close();
});

test('layout shift (CLS) under 0.05', async ({ browser }) => {
  const out: Record<string, unknown> = {};
  for (const width of [390, 1440] as const) {
    const { ctx, page } = await open(browser, width);
    await page.close();
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      const w = window as unknown as { __shifts: { value: number; time: number; input: boolean; nodes: string[] }[] };
      w.__shifts = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; startTime: number; hadRecentInput: boolean; sources?: { node?: Node }[] }[]) {
          w.__shifts.push({
            value: e.value,
            time: e.startTime,
            input: e.hadRecentInput,
            nodes: (e.sources ?? []).map((s) => (s.node instanceof Element ? `${s.node.tagName.toLowerCase()}.${s.node.getAttribute('class') ?? ''}`.slice(0, 120) : String(s.node?.nodeName))),
          });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await p.goto('/', { waitUntil: 'load' });
    await p.waitForTimeout(4000);
    const loadShifts = await p.evaluate(() => (window as unknown as { __shifts: { value: number; input: boolean }[] }).__shifts.filter((s) => !s.input).reduce((a, s) => a + s.value, 0));
    // then scroll the whole page, as a reader would
    const h = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 300; y < h; y += 300) {
      await p.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
      await p.waitForTimeout(120);
    }
    // the scroll must really have reached the bottom of the page
    const reached = await p.evaluate(() => window.scrollY + window.innerHeight);
    expect(reached, `scrolled to the bottom at ${width}`).toBeGreaterThanOrEqual(h - 2);
    await p.waitForTimeout(1500);
    const shifts = await p.evaluate(() => (window as unknown as { __shifts: { value: number; time: number; input: boolean; nodes: string[] }[] }).__shifts);
    // CLS as the web-vitals library defines it: the largest session window (1s gap, 5s cap).
    let max = 0;
    let cur = 0;
    let first = 0;
    let prev = 0;
    for (const s of shifts.filter((x) => !x.input)) {
      if (cur && (s.time - prev > 1000 || s.time - first > 5000)) {
        cur = 0;
      }
      if (!cur) first = s.time;
      cur += s.value;
      prev = s.time;
      max = Math.max(max, cur);
    }
    out[width] = { loadCls: loadShifts, sessionCls: max, scrolledTo: reached, pageHeight: h, total: shifts.reduce((a, s) => a + s.value, 0), shifts };
    expect.soft(loadShifts, `load CLS at ${width}`).toBeLessThan(0.05);
    expect.soft(max, `session CLS at ${width}`).toBeLessThan(0.05);
    await ctx.close();
  }
  writeMetrics('cls', out);
});

test('mobile menu: every item lands its section under the sticky header', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, 390);
  const targets = [
    { label: 'Features', id: 'features' },
    { label: 'Apps', id: 'apps' },
    { label: 'Self-host', id: 'self-host' },
    { label: 'FAQ', id: 'faq' },
    { label: 'Self-host it', id: 'self-host' },
  ];
  for (const startY of [0, 3000]) {
    for (const t of targets) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), startY);
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Open menu' }).click();
      const menu = page.locator('#mobile-menu');
      await menu.getByRole('button', { name: t.label, exact: true }).click();
      await expect(page.locator('#mobile-menu')).toHaveCount(0);
      // Smooth scroll: wait until scrollY has been still for several samples after moving.
      await page.waitForFunction(
        () => {
          const w = window as unknown as { __s?: { y: number; n: number } };
          const y = window.scrollY;
          if (!w.__s || Math.abs(w.__s.y - y) > 0.5) w.__s = { y, n: 0 };
          else w.__s.n++;
          return w.__s.n >= 6;
        },
        undefined,
        { timeout: 15_000, polling: 100 },
      );
      const m = await page.evaluate((id) => ({
        top: document.getElementById(id)!.getBoundingClientRect().top,
        header: document.querySelector('header')!.getBoundingClientRect().bottom,
      }), t.id);
      expect(m.top, `${t.label} from ${startY}: top ${m.top}, header ${m.header}`).toBeGreaterThanOrEqual(m.header - 2);
      expect(m.top, `${t.label} from ${startY}: top ${m.top}, header ${m.header}`).toBeLessThanOrEqual(m.header + 24);
    }
  }
  expect(errors).toEqual([]);
  await ctx.close();
});
