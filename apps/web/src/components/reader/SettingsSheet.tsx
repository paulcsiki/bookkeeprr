'use client';

import { Columns2, Minus, Moon, Plus, RectangleVertical, Rows3, Sun, Sunset } from 'lucide-react';
import { cn } from '@/lib/utils';
import { READER_THEME_KEYS, type ReaderThemeKey } from './lib/reader-theme';
import { useReaderTheme } from './ReaderContext';
import { PanelSection, PanelShell, RSlider, RSwitch, Seg } from './chrome-kit';
import { FONT_SIZE_MAX, FONT_SIZE_MIN, LINE_H_MAX, LINE_H_MIN } from './lib/text-settings';

export type ReaderFontKey = 'book' | 'serif' | 'sans' | 'mono' | 'dys';
export type ReaderPageMode = 'paged' | 'scroll';
export type ReaderSpread = 'single' | 'double' | 'webtoon';
export type ReaderDir = 'rtl' | 'ltr';
export type ReaderChromeMode = 'bar' | 'floating';
export type ReaderFit = 'height' | 'width';

const THEME_LABELS: Record<ReaderThemeKey, string> = {
  paper: 'Paper',
  sepia: 'Sepia',
  dark: 'Dark',
  oled: 'OLED',
};

/** Text-book display settings the panel edits. */
export interface TextDisplay {
  font: ReaderFontKey;
  fontSize: number;
  lineH: number;
  pageMode: ReaderPageMode;
  /** PDFs have fixed pages; hide the page-flow switch for them. */
  pageModeSupported: boolean;
  /** PDFs ignore font settings; hide them. */
  fontSupported: boolean;
  /** PDF only: fit the whole page, or fill the width and scroll. */
  fit?: ReaderFit;
  fitSupported?: boolean;
  set: (
    patch: Partial<Pick<TextDisplay, 'font' | 'fontSize' | 'lineH' | 'pageMode' | 'fit'>>,
  ) => void;
}

/** Comics display settings the panel edits. */
export interface ComicsDisplay {
  spread: ReaderSpread;
  dir: ReaderDir;
  fit: ReaderFit;
  coverAlone: boolean;
  set: (patch: Partial<Pick<ComicsDisplay, 'spread' | 'dir' | 'fit' | 'coverAlone'>>) => void;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * The Display panel: page theme (+ match system), text or page layout,
 * brightness / warmth and the controls style. Theme, brightness and warmth
 * come from the surrounding `ReaderRoot`.
 */
export function DisplayPanel({
  text,
  comics,
  chromeMode,
  setChromeMode,
  onClose,
}: {
  text?: TextDisplay;
  comics?: ComicsDisplay;
  chromeMode: ReaderChromeMode;
  setChromeMode: (m: ReaderChromeMode) => void;
  onClose: () => void;
}): React.JSX.Element {
  const theme = useReaderTheme();
  return (
    <PanelShell title="Display" onClose={onClose}>
      <PanelSection
        title="Theme"
        right={
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--reader-ink-soft)]">
            Match system
            <RSwitch on={theme.auto} onChange={theme.setAuto} label="Match system appearance" />
          </label>
        }
      >
        <div className="grid grid-cols-4 gap-2">
          {READER_THEME_KEYS.map((t) => {
            const on = theme.themeKey === t && !theme.auto;
            return (
              <button
                key={t}
                type="button"
                onClick={() => theme.setTheme(t)}
                aria-pressed={on}
                aria-label={`${THEME_LABELS[t]} theme`}
                className="flex flex-col items-center gap-1.5"
              >
                <span
                  data-reader-theme={t}
                  className={cn(
                    'grid h-14 w-full place-items-center rounded-xl border bg-[var(--reader-page)] font-serif text-[18px] font-semibold text-[var(--reader-ink)] transition',
                    on ? 'border-primary ring-2 ring-primary' : 'border-[var(--reader-line-2)]',
                  )}
                >
                  Aa
                </span>
                <span
                  className={cn(
                    'text-[12px]',
                    on ? 'font-semibold text-[var(--reader-ink)]' : 'text-[var(--reader-ink-soft)]',
                  )}
                >
                  {THEME_LABELS[t]}
                </span>
              </button>
            );
          })}
        </div>
      </PanelSection>

      {text && (text.fontSupported || text.pageModeSupported || text.fitSupported) && (
        <PanelSection title="Text">
          {text.fontSupported && (
            <>
              <div className="flex items-center gap-3">
                <div className="flex flex-1 items-center rounded-xl bg-[var(--reader-chrome-2)] p-1">
                  <button
                    type="button"
                    aria-label="Smaller text"
                    onClick={() =>
                      text.set({ fontSize: Math.max(FONT_SIZE_MIN, text.fontSize - 1) })
                    }
                    className="grid h-9 w-11 place-items-center rounded-lg text-[var(--reader-ink-soft)] hover:bg-[var(--reader-page)]"
                  >
                    <span className="font-serif text-[13px]">A</span>
                  </button>
                  <span
                    data-testid="reader-font-size"
                    className="flex-1 text-center font-mono text-[13px] tabular-nums text-[var(--reader-ink)]"
                  >
                    {text.fontSize}pt
                  </span>
                  <button
                    type="button"
                    aria-label="Larger text"
                    onClick={() =>
                      text.set({ fontSize: Math.min(FONT_SIZE_MAX, text.fontSize + 1) })
                    }
                    className="grid h-9 w-11 place-items-center rounded-lg text-[var(--reader-ink-soft)] hover:bg-[var(--reader-page)]"
                  >
                    <span className="font-serif text-[19px]">A</span>
                  </button>
                </div>
                <div className="flex items-center rounded-xl bg-[var(--reader-chrome-2)] p-1">
                  <button
                    type="button"
                    aria-label="Tighter lines"
                    onClick={() =>
                      text.set({ lineH: Math.max(LINE_H_MIN, round2(text.lineH - 0.05)) })
                    }
                    className="grid size-9 place-items-center rounded-lg text-[var(--reader-ink-soft)] hover:bg-[var(--reader-page)]"
                  >
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <span
                    className="w-12 text-center font-mono text-[13px] tabular-nums text-[var(--reader-ink)]"
                    title="Line spacing"
                  >
                    {text.lineH.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    aria-label="Looser lines"
                    onClick={() =>
                      text.set({ lineH: Math.min(LINE_H_MAX, round2(text.lineH + 0.05)) })
                    }
                    className="grid size-9 place-items-center rounded-lg text-[var(--reader-ink-soft)] hover:bg-[var(--reader-page)]"
                  >
                    <Plus className="size-4" aria-hidden />
                  </button>
                </div>
              </div>
              <div className="mt-3">
                <Seg
                  label="Font"
                  value={text.font}
                  onChange={(f) => text.set({ font: f })}
                  options={[
                    { v: 'book', l: 'Book' },
                    { v: 'serif', l: 'Serif' },
                    { v: 'sans', l: 'Sans' },
                    { v: 'mono', l: 'Mono' },
                    { v: 'dys', l: 'Dyslexic' },
                  ]}
                />
              </div>
            </>
          )}
          {text.pageModeSupported && (
            <div className={text.fontSupported ? 'mt-3' : undefined}>
              <Seg
                label="Page flow"
                value={text.pageMode}
                onChange={(m) => text.set({ pageMode: m })}
                options={[
                  { v: 'paged', l: 'Pages' },
                  { v: 'scroll', l: 'Scroll' },
                ]}
              />
            </div>
          )}
          {text.fitSupported && (
            <div className={text.fontSupported || text.pageModeSupported ? 'mt-3' : undefined}>
              <Seg
                label="Fit"
                value={text.fit ?? 'height'}
                onChange={(v) => text.set({ fit: v })}
                options={[
                  { v: 'height', l: 'Fit page' },
                  { v: 'width', l: 'Fit width' },
                ]}
              />
            </div>
          )}
        </PanelSection>
      )}

      {comics && (
        <PanelSection title="Pages">
          <Seg
            label="Layout"
            value={comics.spread}
            onChange={(v) => comics.set({ spread: v })}
            options={[
              { v: 'single', l: 'Single', icon: RectangleVertical },
              { v: 'double', l: 'Two pages', icon: Columns2 },
              { v: 'webtoon', l: 'Scroll', icon: Rows3 },
            ]}
          />
          <div className="mt-3">
            <Seg
              label="Reading direction"
              value={comics.dir}
              onChange={(v) => comics.set({ dir: v })}
              options={[
                { v: 'rtl', l: 'Right to left' },
                { v: 'ltr', l: 'Left to right' },
              ]}
            />
          </div>
          {comics.spread !== 'webtoon' && (
            <div className="mt-3">
              <Seg
                label="Fit"
                value={comics.fit}
                onChange={(v) => comics.set({ fit: v })}
                options={[
                  { v: 'height', l: 'Fit height' },
                  { v: 'width', l: 'Fit width' },
                ]}
              />
            </div>
          )}
          {comics.spread === 'double' && (
            <label className="mt-3.5 flex items-center justify-between gap-3 text-[13.5px] text-[var(--reader-ink)]">
              <span>
                Show the cover on its own
                <span className="block text-[12px] text-[var(--reader-ink-soft)]">
                  Keeps two-page art lined up
                </span>
              </span>
              <RSwitch
                on={comics.coverAlone}
                onChange={(v) => comics.set({ coverAlone: v })}
                label="Show the cover on its own"
              />
            </label>
          )}
        </PanelSection>
      )}

      <PanelSection title="Light">
        <div className="flex flex-col gap-3">
          <RSlider
            label="Brightness"
            value={Math.round(theme.brightness * 100)}
            onChange={(v) => theme.setBrightness(v / 100)}
            lo={Moon}
            hi={Sun}
          />
          <RSlider
            label="Warmth"
            value={Math.round(theme.warmth * 100)}
            onChange={(v) => theme.setWarmth(v / 100)}
            lo={Sun}
            hi={Sunset}
          />
        </div>
      </PanelSection>

      <PanelSection title="Controls">
        <Seg
          label="Controls style"
          value={chromeMode}
          onChange={setChromeMode}
          options={[
            { v: 'bar', l: 'Bars' },
            { v: 'floating', l: 'Floating' },
          ]}
        />
      </PanelSection>
    </PanelShell>
  );
}

export const PLAYBACK_SPEEDS = [0.8, 1, 1.2, 1.5, 1.75, 2] as const;
/** Sleep timer choices in minutes; `-1` = at the end of the current chapter. */
export const SLEEP_CHOICES = [0, 5, 15, 30, 45, 60, -1] as const;
export const SLEEP_END_OF_CHAPTER = -1;

function sleepLabel(m: number): string {
  if (m === 0) return 'Off';
  if (m === SLEEP_END_OF_CHAPTER) return 'End of chapter';
  return `${m}m`;
}

/** The audiobook Playback panel: speed, sleep timer, chapter-list auto-scroll. */
export function PlaybackPanel({
  speed,
  setSpeed,
  sleep,
  setSleep,
  autoScroll,
  setAutoScroll,
  chromeMode,
  setChromeMode,
  onClose,
}: {
  speed: number;
  setSpeed: (n: number) => void;
  sleep: number;
  setSleep: (m: number) => void;
  autoScroll: boolean;
  setAutoScroll: (v: boolean) => void;
  chromeMode: ReaderChromeMode;
  setChromeMode: (m: ReaderChromeMode) => void;
  onClose: () => void;
}): React.JSX.Element {
  const chip = (on: boolean) =>
    cn(
      'h-9 rounded-lg text-[13px] font-medium transition',
      on
        ? 'bg-[var(--reader-accent)] text-primary-foreground'
        : 'bg-[var(--reader-chrome-2)] text-[var(--reader-ink-soft)] hover:text-[var(--reader-ink)]',
    );
  return (
    <PanelShell title="Playback" onClose={onClose}>
      <PanelSection
        title="Speed"
        right={<span className="font-mono text-[12px] text-[var(--reader-ink)]">{speed}×</span>}
      >
        <div className="grid grid-cols-6 gap-1.5">
          {PLAYBACK_SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              aria-label={`${s}× speed`}
              onClick={() => setSpeed(s)}
              className={cn(chip(speed === s), 'font-mono')}
            >
              {s}×
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Sleep timer">
        <div className="grid grid-cols-4 gap-1.5">
          {SLEEP_CHOICES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={sleep === m}
              onClick={() => setSleep(m)}
              className={cn(chip(sleep === m), m === SLEEP_END_OF_CHAPTER && 'col-span-2')}
            >
              {sleepLabel(m)}
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Chapter list">
        <label className="flex items-center justify-between gap-3 text-[13.5px] text-[var(--reader-ink)]">
          Keep the current chapter in view
          <RSwitch on={autoScroll} onChange={setAutoScroll} label="Auto-scroll chapter list" />
        </label>
      </PanelSection>
      <PanelSection title="Controls">
        <Seg
          label="Controls style"
          value={chromeMode}
          onChange={setChromeMode}
          options={[
            { v: 'bar', l: 'Bars' },
            { v: 'floating', l: 'Floating' },
          ]}
        />
      </PanelSection>
    </PanelShell>
  );
}
