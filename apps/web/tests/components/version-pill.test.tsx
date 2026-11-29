/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const apiFetch = vi.fn();

vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
// The history dialog pulls in extra deps we don't need here.
vi.mock('@/components/VersionHistoryDialog', () => ({
  VersionHistoryDialog: () => null,
}));

import { VersionPill } from '@/components/VersionPill';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('VersionPill', () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  function mockUpdates(state: Record<string, unknown>, updateAvailable: boolean): void {
    apiFetch.mockImplementation(async () =>
      json({ buildInfo: { version: '1.0.0', commit: 'abc' }, state, updateAvailable }),
    );
  }

  async function renderPill(): Promise<HTMLElement> {
    render(<VersionPill />);
    const button = await screen.findByRole('button');
    // Only the version and commit are shown; the status is the icon colour.
    expect(screen.getByText('1.0.0 (abc)')).toBeTruthy();
    expect(screen.queryByText(/Up To Date|Update Available/i)).toBeNull();
    return button;
  }

  function icon(button: HTMLElement): SVGElement {
    return button.querySelector('svg') as SVGElement;
  }

  it('is green when the version is known to be current', async () => {
    mockUpdates({ latestVersion: '1.0.0' }, false);
    const button = await renderPill();
    expect(icon(button).getAttribute('class')).toContain('text-[var(--color-ok)]');
    expect(button.getAttribute('title')).toBe('1.0.0 (abc) · Up to date');
    expect(button.getAttribute('aria-label')).toBe('1.0.0 (abc) · Up to date');
  });

  it('is orange when an update is available, and never shows the latest version', async () => {
    mockUpdates({ latestVersion: '1.2.0' }, true);
    const button = await renderPill();
    expect(icon(button).getAttribute('class')).toContain('text-warn');
    expect(button.getAttribute('title')).toBe('1.0.0 (abc) · Update available');
    expect(screen.queryByText(/1\.2\.0/)).toBeNull();
  });

  it('is gray when no update check has run yet', async () => {
    mockUpdates({ latestVersion: null, fetchError: null }, false);
    const button = await renderPill();
    expect(icon(button).getAttribute('class')).toContain('text-muted-foreground');
    expect(button.getAttribute('title')).toBe('1.0.0 (abc) · Update status unknown');
  });

  it('is gray when the update check errored', async () => {
    mockUpdates({ latestVersion: '1.0.0', fetchError: 'network down' }, false);
    const button = await renderPill();
    expect(icon(button).getAttribute('class')).toContain('text-muted-foreground');
  });
});
