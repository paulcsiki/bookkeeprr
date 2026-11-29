/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('@/components/hooks/useChangelogSeen', () => ({
  useChangelogSeen: () => ({ lastSeen: '1.1.1', isLoading: false, markSeen: vi.fn() }),
}));

import { ChangelogDialog } from '@/components/ChangelogDialog';
import { ReleaseNotes, parseReleaseNotes } from '@/components/ReleaseNotes';

const rootChangelog = readFileSync(join(__dirname, '../../../../CHANGELOG.md'), 'utf8');

/** The body of one version section, exactly as the release script publishes it. */
function sectionBody(version: string): string {
  const start = rootChangelog.indexOf(`## v${version} `);
  expect(start).toBeGreaterThanOrEqual(0);
  const rest = rootChangelog.slice(start);
  const next = rest.indexOf('\n## ', 3);
  const section = next === -1 ? rest : rest.slice(0, next);
  return section.split('\n').slice(1).join('\n').trim();
}

describe('release notes renderer', () => {
  it('parses headings, bullets and paragraphs', () => {
    const blocks = parseReleaseNotes('### Fixed\n\n- one\n- two\n\nplain text\nmore');
    expect(blocks).toEqual([
      { kind: 'heading', level: 3, text: 'Fixed' },
      { kind: 'list', items: ['one', 'two'] },
      { kind: 'para', text: 'plain text more' },
    ]);
  });

  it('renders bold, code and https links; refuses other link schemes', () => {
    render(
      <ReleaseNotes
        body={'- **Bold** `X_Y` [ok](https://example.com) [bad](javascript:alert(1))'}
      />,
    );
    expect(screen.getByText('Bold').tagName).toBe('STRONG');
    expect(screen.getByText('X_Y').tagName).toBe('CODE');
    expect(screen.getByRole('link', { name: 'ok' }).getAttribute('href')).toBe(
      'https://example.com',
    );
    expect(screen.queryByRole('link', { name: 'bad' })).toBeNull();
  });
});

describe('ChangelogDialog with the 1.2.0 release notes', () => {
  it('renders structured headings and bullets, and says there is a security fix', async () => {
    const body = sectionBody('1.2.0');
    apiFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          buildInfo: { version: '1.2.0' },
          state: {
            latestReleaseBody: body,
            latestReleaseUrl: 'https://github.com/x/y/releases/v1.2.0',
          },
          config: { showChangelogOnFirstLaunch: true },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    render(<ChangelogDialog />);
    const notes = await screen.findByTestId('release-notes');

    const headings = within(notes)
      .getAllByRole('heading')
      .map((h) => h.textContent);
    expect(headings).toEqual(['Security', 'Added', 'Changed', 'Fixed']);
    expect(within(notes).getAllByRole('listitem').length).toBeGreaterThan(20);
    // No raw markdown markers leak into the visible text.
    expect(notes.textContent).not.toMatch(/\*\*|^### |\]\(https/m);
    expect(within(notes).getByText(/includes a security fix/i).tagName).toBe('STRONG');
    expect(within(notes).getByText('BOOKKEEPRR_SETUP_TOKEN').tagName).toBe('CODE');
    expect(notes.textContent).not.toMatch(/forward-auth|TRUSTED_PROXIES|rate limit/i);
    expect(within(notes).getByRole('link', { name: /reverse proxy guide/i })).toBeTruthy();
  });
});
