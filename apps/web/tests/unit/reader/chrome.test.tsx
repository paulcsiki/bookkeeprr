// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { ReaderBookmark, ReaderManifest } from '@bookkeeprr/types';
import { ReaderTopBar, FloatingChrome, SaveIndicator } from '@/components/reader/ReaderTopBar';
import { ProgressRail } from '@/components/reader/ProgressRail';
import { DisplayPanel, PlaybackPanel } from '@/components/reader/SettingsSheet';
import { BookmarkList, SidePanel, TocList, bookmarkWhen } from '@/components/reader/SidePanel';
import { ReaderRoot } from '@/components/reader/ReaderRoot';
import { RestartToast } from '@/components/reader/RestartToast';
import { chapterAt, posFromClientX } from '@/components/reader/lib/format';

function pagedManifest(): ReaderManifest {
  return {
    readableKey: 'page:file:1',
    contentType: 'ebook',
    reader: 'text',
    format: 'epub',
    title: 'The Lantern of the Deep',
    author: 'Wren Castellan',
    seriesId: 1,
    volumeLabel: 'Vol. 2',
    pageCount: 300,
    chapters: [
      { title: 'I. The Kessler Shelf', startPage: 1 },
      { title: 'II. Four Seconds', startPage: 40 },
      { title: 'III. Deliberate Silence', startPage: 120 },
    ],
    progress: {
      readableKey: 'page:file:1',
      position: 0,
      locator: null,
      finished: false,
      restartedFromFinish: false,
    },
  };
}

function bookmark(over: Partial<ReaderBookmark> = {}): ReaderBookmark {
  return {
    id: 1,
    readableKey: 'page:file:1',
    position: 0.4,
    locator: { page: 33 },
    label: 'Page 34',
    excerpt: 'Ch. 62 · Seeds',
    note: null,
    deviceName: 'iPhone',
    createdAt: new Date().toISOString(),
    ...over,
  };
}

describe('ReaderTopBar', () => {
  const base = {
    manifest: pagedManifest(),
    kind: 'text' as const,
    sub: 'II. Four Seconds',
    save: 'saved' as const,
    bookmarked: false,
  };

  it('renders the title, volume label and chapter line', () => {
    render(<ReaderTopBar {...base} />);
    expect(screen.getByText(/The Lantern of the Deep/)).toBeTruthy();
    expect(screen.getByText(/Vol\. 2/)).toBeTruthy();
    expect(screen.getByText('II. Four Seconds')).toBeTruthy();
  });

  it('wires the panel, display, bookmark and fullscreen buttons', () => {
    const onPanel = vi.fn();
    const onDisplay = vi.fn();
    const onBookmark = vi.fn();
    const onFullscreen = vi.fn();
    render(
      <ReaderTopBar
        {...base}
        onPanel={onPanel}
        onDisplay={onDisplay}
        onBookmark={onBookmark}
        onFullscreen={onFullscreen}
      />,
    );
    fireEvent.click(screen.getByLabelText('Contents and bookmarks'));
    fireEvent.click(screen.getByLabelText('Display settings'));
    fireEvent.click(screen.getByLabelText('Bookmark this spot'));
    fireEvent.click(screen.getByLabelText('Full screen'));
    expect(onPanel).toHaveBeenCalledTimes(1);
    expect(onDisplay).toHaveBeenCalledTimes(1);
    expect(onBookmark).toHaveBeenCalledTimes(1);
    expect(onFullscreen).toHaveBeenCalledTimes(1);
  });

  it('shows the bookmark as pressed when the place is bookmarked', () => {
    render(<ReaderTopBar {...base} bookmarked />);
    expect(screen.getByLabelText('Remove bookmark').getAttribute('aria-pressed')).toBe('true');
  });

  it('labels the audio controls for playback', () => {
    render(<ReaderTopBar {...base} kind="audio" />);
    expect(screen.getByLabelText('Playback settings')).toBeTruthy();
    expect(screen.getByLabelText('Chapters and bookmarks')).toBeTruthy();
  });

  it('shows the comics mode chip', () => {
    render(<ReaderTopBar {...base} kind="comics" modeLabel="R→L · Two pages" />);
    expect(screen.getByTestId('reader-mode-chip').textContent).toBe('R→L · Two pages');
  });
});

describe('SaveIndicator', () => {
  it.each(['saved', 'saving', 'offline'] as const)('renders the %s state', (state) => {
    render(<SaveIndicator state={state} />);
    expect(screen.getByTestId('reader-save-state').getAttribute('data-state')).toBe(state);
  });
});

describe('FloatingChrome', () => {
  it('shows the percent and a progress line', () => {
    render(
      <FloatingChrome manifest={pagedManifest()} kind="text" position={0.42} bookmarked={false} />,
    );
    expect(screen.getByText('42%')).toBeTruthy();
  });
});

describe('ProgressRail', () => {
  it('renders both labels and a slider with the position', () => {
    render(<ProgressRail position={0.25} left="Page 10 of 40" right="25%" />);
    expect(screen.getByText('Page 10 of 40')).toBeTruthy();
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('25');
  });

  it('posFromClientX maps a click to a 0..1 position', () => {
    expect(posFromClientX(150, { left: 100, width: 200 })).toBeCloseTo(0.25);
  });

  it('calls onScrub on pointer down and arrow keys', () => {
    const onScrub = vi.fn();
    render(<ProgressRail position={0.5} left="a" right="b" onScrub={onScrub} />);
    const rail = screen.getByRole('slider');
    fireEvent.pointerDown(rail, { clientX: 0 });
    expect(onScrub).toHaveBeenCalled();
    fireEvent.keyDown(rail, { key: 'ArrowRight' });
    expect(onScrub).toHaveBeenLastCalledWith(0.51);
  });

  it('shows the preview bubble on hover', () => {
    render(
      <ProgressRail
        position={0}
        left="a"
        right="b"
        bubble={(p) => <span>at {p.toFixed(1)}</span>}
      />,
    );
    fireEvent.mouseMove(screen.getByRole('slider'), { clientX: 0 });
    expect(screen.getByTestId('reader-scrub-bubble')).toBeTruthy();
  });
});

describe('DisplayPanel', () => {
  function renderPanel(ui: React.ReactNode) {
    return render(
      <ReaderRoot initialTheme="paper" initialAuto={false}>
        {ui}
      </ReaderRoot>,
    );
  }

  it('picks a theme', () => {
    const { container } = renderPanel(
      <DisplayPanel chromeMode="bar" setChromeMode={vi.fn()} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByLabelText('OLED theme'));
    expect(container.querySelector('[data-reader-theme]')?.getAttribute('data-reader-theme')).toBe(
      'oled',
    );
  });

  it('text: steps the font size', () => {
    const set = vi.fn();
    renderPanel(
      <DisplayPanel
        text={{
          font: 'serif',
          fontSize: 18,
          lineH: 1.6,
          pageMode: 'paged',
          pageModeSupported: true,
          fontSupported: true,
          set,
        }}
        chromeMode="bar"
        setChromeMode={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId('reader-font-size').textContent).toBe('18pt');
    fireEvent.click(screen.getByLabelText('Larger text'));
    expect(set).toHaveBeenCalledWith({ fontSize: 19 });
  });

  it('text: offers the five fonts, including Book', () => {
    const set = vi.fn();
    renderPanel(
      <DisplayPanel
        text={{
          font: 'book',
          fontSize: 18,
          lineH: 1.6,
          pageMode: 'paged',
          pageModeSupported: true,
          fontSupported: true,
          set,
        }}
        chromeMode="bar"
        setChromeMode={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    for (const l of ['Book', 'Serif', 'Sans', 'Mono', 'Dyslexic']) {
      expect(screen.getByRole('radio', { name: l })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('radio', { name: 'Mono' }));
    expect(set).toHaveBeenCalledWith({ font: 'mono' });
  });

  it('pdf: shows Fit and no font control', () => {
    const set = vi.fn();
    renderPanel(
      <DisplayPanel
        text={{
          font: 'book',
          fontSize: 18,
          lineH: 1.6,
          pageMode: 'paged',
          pageModeSupported: false,
          fontSupported: false,
          fit: 'height',
          fitSupported: true,
          set,
        }}
        chromeMode="bar"
        setChromeMode={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole('radio', { name: 'Serif' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Fit width' }));
    expect(set).toHaveBeenCalledWith({ fit: 'width' });
  });

  it('comics: layout, direction, fit and cover-alone', () => {
    const set = vi.fn();
    renderPanel(
      <DisplayPanel
        comics={{ spread: 'double', dir: 'rtl', fit: 'height', coverAlone: true, set }}
        chromeMode="bar"
        setChromeMode={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: /Scroll/ }));
    expect(set).toHaveBeenCalledWith({ spread: 'webtoon' });
    fireEvent.click(screen.getByRole('radio', { name: 'Left to right' }));
    expect(set).toHaveBeenCalledWith({ dir: 'ltr' });
    fireEvent.click(screen.getByRole('radio', { name: 'Fit width' }));
    expect(set).toHaveBeenCalledWith({ fit: 'width' });
    fireEvent.click(screen.getByRole('switch', { name: 'Show the cover on its own' }));
    expect(set).toHaveBeenCalledWith({ coverAlone: false });
  });

  it('switches the controls style', () => {
    const setChromeMode = vi.fn();
    renderPanel(<DisplayPanel chromeMode="bar" setChromeMode={setChromeMode} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Floating' }));
    expect(setChromeMode).toHaveBeenCalledWith('floating');
  });
});

describe('PlaybackPanel', () => {
  it('sets speed and the end-of-chapter sleep timer', () => {
    const setSpeed = vi.fn();
    const setSleep = vi.fn();
    render(
      <PlaybackPanel
        speed={1}
        setSpeed={setSpeed}
        sleep={0}
        setSleep={setSleep}
        autoScroll
        setAutoScroll={vi.fn()}
        chromeMode="bar"
        setChromeMode={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('1.5× speed'));
    expect(setSpeed).toHaveBeenCalledWith(1.5);
    fireEvent.click(screen.getByText('End of chapter'));
    expect(setSleep).toHaveBeenCalledWith(-1);
  });
});

describe('SidePanel', () => {
  it('switches tabs and closes', () => {
    const setTab = vi.fn();
    const onClose = vi.fn();
    render(
      <SidePanel
        title="Book"
        tabs={[
          { k: 'contents', l: 'Contents', n: 3 },
          { k: 'bookmarks', l: 'Bookmarks', n: 0 },
        ]}
        tab="contents"
        setTab={setTab}
        onClose={onClose}
      >
        body
      </SidePanel>,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Bookmarks/ }));
    expect(setTab).toHaveBeenCalledWith('bookmarks');
    fireEvent.click(screen.getByLabelText('Close panel'));
    expect(onClose).toHaveBeenCalled();
  });

  it('TocList marks the current entry, indents by depth and picks', () => {
    const onPick = vi.fn();
    render(
      <TocList
        rows={[
          { label: 'Part One', depth: 0 },
          { label: 'Section', depth: 1 },
        ]}
        current={1}
        onPick={onPick}
      />,
    );
    const cur = screen.getByRole('button', { name: /Section/ });
    expect(cur.getAttribute('aria-current')).toBe('true');
    expect(cur.style.paddingLeft).toBe('28px');
    fireEvent.click(screen.getByRole('button', { name: /Part One/ }));
    expect(onPick).toHaveBeenCalledWith(0);
  });

  it('BookmarkList shows the empty state', () => {
    render(<BookmarkList items={[]} kind="comics" onGo={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('No bookmarks yet')).toBeTruthy();
  });

  it('BookmarkList goes to and deletes a bookmark', () => {
    const onGo = vi.fn();
    const onDelete = vi.fn();
    const b = bookmark();
    render(<BookmarkList items={[b]} kind="comics" onGo={onGo} onDelete={onDelete} />);
    const list = screen.getByTestId('bookmark-list');
    fireEvent.click(within(list).getByText('Page 34'));
    expect(onGo).toHaveBeenCalledWith(b);
    fireEvent.click(screen.getByLabelText('Delete bookmark Page 34'));
    expect(onDelete).toHaveBeenCalledWith(b);
  });

  it('bookmarkWhen reads like "Yesterday · iPhone"', () => {
    const now = new Date('2026-11-20T12:00:00');
    expect(bookmarkWhen(bookmark({ createdAt: '2026-11-19T09:00:00' }), now)).toBe(
      'Yesterday · iPhone',
    );
    expect(
      bookmarkWhen(bookmark({ createdAt: '2026-11-20T09:00:00', deviceName: null }), now),
    ).toBe('Today');
  });
});

describe('RestartToast', () => {
  it('renders the starting-over message', () => {
    render(<RestartToast />);
    expect(screen.getByText(/You finished this last time/i)).toBeTruthy();
  });
});

describe('chapterAt (manifest)', () => {
  it('resolves the chapter for a paged position', () => {
    const m = pagedManifest();
    expect(chapterAt(m, 0.5)?.title).toBe('III. Deliberate Silence');
    expect(chapterAt(m, 0)?.title).toBe('I. The Kessler Shelf');
  });
});
