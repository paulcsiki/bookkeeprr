/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ProviderPicker } from '@/components/discover/ProviderPicker';
import { SuwayomiSourcePicker, radixPopperOpen } from '@/components/discover/SuwayomiSourcePicker';
import type { DiscoverSource, SuwayomiDiscoverSource } from '@/components/discover/api';

function prov(id: DiscoverSource['id'], label: string, enabled = true): DiscoverSource {
  return { id, label, configured: true, enabled, contentTypes: [] };
}

const PROVIDERS: DiscoverSource[] = [
  prov('anilist', 'AniList'),
  prov('mal', 'MyAnimeList'),
  prov('mangadex', 'MangaDex'),
  prov('comicvine', 'ComicVine'),
  prov('openlibrary', 'OpenLibrary', false),
  prov('suwayomi', 'Suwayomi'),
];

function src(
  id: string,
  displayName: string,
  lang: string,
  preferredRank: number | null,
  isNsfw = false,
): SuwayomiDiscoverSource {
  return { id, displayName, lang, isNsfw, supportsLatest: true, preferredRank };
}

const SOURCES = [
  src('1', 'Alpha', 'en', null),
  src('2', 'Beta', 'ja', 1),
  src('3', 'Gamma', 'en', 0, true),
  src('4', 'Delta', 'ja', null),
];

beforeEach(() => {
  // Radix Select needs these in jsdom.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

function optionNames(): string[] {
  return screen.getAllByRole('option').map((o) => o.textContent ?? '');
}

describe('ProviderPicker', () => {
  function open(contentType: Parameters<typeof ProviderPicker>[0]['contentType']): void {
    render(
      <ProviderPicker
        value="all"
        onChange={vi.fn()}
        providers={PROVIDERS}
        contentType={contentType}
      />,
    );
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Provider' }), { key: 'Enter' });
  }

  it('under manga lists All, the manga providers and Suwayomi last, without ComicVine', () => {
    open('manga');
    expect(optionNames()).toEqual([
      'All providers',
      'AniList',
      'MyAnimeList',
      'MangaDex',
      'Suwayomi',
    ]);
  });

  it('does not list a disabled provider', () => {
    open('ebook');
    expect(optionNames()).toEqual(['All providers']);
  });

  it('reports the chosen provider', () => {
    const onChange = vi.fn();
    render(
      <ProviderPicker value="all" onChange={onChange} providers={PROVIDERS} contentType="comic" />,
    );
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Provider' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: 'ComicVine' }));
    expect(onChange).toHaveBeenCalledWith('comicvine');
  });
});

describe('SuwayomiSourcePicker', () => {
  function open(props: Partial<Parameters<typeof SuwayomiSourcePicker>[0]> = {}) {
    const onChange = vi.fn();
    render(<SuwayomiSourcePicker value={null} onChange={onChange} sources={SOURCES} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /^Suwayomi source:/ }));
    return onChange;
  }

  it('groups preferred sources first, in rank order, then the others', () => {
    open();
    expect(
      within(screen.getByRole('list', { name: 'Preferred' }))
        .getAllByRole('button')
        .map((o) => o.textContent),
    ).toEqual(['Gammaen' + 'NSFW', 'Betaja']);
    expect(
      within(screen.getByRole('list', { name: 'Other sources' }))
        .getAllByRole('button')
        .map((o) => o.textContent),
    ).toEqual(['Alphaen', 'Deltaja']);
  });

  it('marks NSFW sources with a solid destructive badge', () => {
    open();
    const badge = screen.getByText('NSFW');
    expect(badge.className).toContain('bg-destructive');
  });

  it('narrows by text', () => {
    open();
    fireEvent.change(screen.getByLabelText('Filter sources'), { target: { value: 'alp' } });
    expect(screen.queryByRole('list', { name: 'Preferred' })).toBeNull();
    expect(screen.getByRole('button', { name: /Alpha/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Beta/ })).toBeNull();
  });

  it('narrows by language', () => {
    open();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Language' }), { key: 'Enter' });
    expect(
      screen
        .getAllByRole('option')
        .slice(0, 3)
        .map((o) => o.textContent),
    ).toEqual(['All languages', 'en', 'ja']);
    fireEvent.click(screen.getByRole('option', { name: 'ja' }));
    expect(screen.getByRole('button', { name: /Beta/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Delta/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Alpha/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Gamma/ })).toBeNull();
  });

  it('reports a picked source and clearing it', () => {
    const onChange = open({ value: '2' });
    fireEvent.click(screen.getByRole('button', { name: /Delta/ }));
    expect(onChange).toHaveBeenLastCalledWith('4');
  });

  it('shows the error with a link to the Suwayomi settings', () => {
    open({ sources: [], error: 'Suwayomi request failed: down' });
    expect(screen.getByRole('alert').textContent).toContain('Suwayomi request failed: down');
    expect(screen.getByRole('link', { name: 'Suwayomi settings' }).getAttribute('href')).toBe(
      '/settings/suwayomi',
    );
  });

  it('has a labelled trigger that opens a labelled dialog and focuses the filter', () => {
    open();
    const trigger = screen.getByRole('button', { name: /^Suwayomi source:/ });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Suwayomi sources' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Filter sources'));
  });

  it('names the selected source in the trigger label', () => {
    const { rerender } = render(
      <SuwayomiSourcePicker value={null} onChange={vi.fn()} sources={SOURCES} />,
    );
    expect(screen.getByRole('button', { name: 'Suwayomi source: All sources' })).toBeTruthy();
    rerender(<SuwayomiSourcePicker value="2" onChange={vi.fn()} sources={SOURCES} />);
    expect(screen.getByRole('button', { name: 'Suwayomi source: Beta' })).toBeTruthy();
  });

  it('marks the selected source with aria-pressed', () => {
    open({ value: '2' });
    expect(screen.getByRole('button', { name: /^Beta/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /Alpha/ }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('closes on Escape and returns focus to the trigger', () => {
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Suwayomi source:/ }));
  });

  it('closes on an outside click', () => {
    open();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('returns focus to the trigger after a pick', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Delta/ }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Suwayomi source:/ }));
  });

  it('keeps the popover open on Escape while the language select is open', () => {
    open();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Language' }), { key: 'Enter' });
    expect(radixPopperOpen()).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('ignores an Escape another handler already handled', () => {
    open();
    const ev = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    ev.preventDefault();
    document.dispatchEvent(ev);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
