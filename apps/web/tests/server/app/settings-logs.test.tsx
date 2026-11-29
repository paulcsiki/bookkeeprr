/** @vitest-environment jsdom */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { stubElementHeight } from '../../helpers/stub-layout';
import { LogFilesViewer } from '@/app/(app)/settings/logs/LogFilesViewer';

const LINES = [
  JSON.stringify({ level: 30, time: 1700000000000, component: 'tick', msg: 'worker tick' }),
  JSON.stringify({ level: 40, time: 1700000001000, component: 'matcher', msg: 'bad release' }),
  JSON.stringify({ level: 50, time: 1700000002000, component: 'qbt_watch', msg: 'stalled' }),
  'plain text line',
];

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(
    async () =>
      new Response(
        JSON.stringify({ lines: LINES, totalBytes: 100, hasMore: false, nextBefore: 0 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  ),
}));

stubElementHeight(600);

const FILES = [{ name: 'bookkeeprr-2026-05-25.log', sizeBytes: 1024, mtime: 1700000000000 }];

describe('LogFilesViewer', () => {
  it('renders the file list', () => {
    render(<LogFilesViewer initialFiles={FILES} />);
    expect(screen.getByText('bookkeeprr-2026-05-25.log')).toBeTruthy();
  });

  it('renders empty state when no files', () => {
    render(<LogFilesViewer initialFiles={[]} />);
    expect(screen.getByText(/No log files yet/i)).toBeTruthy();
  });

  it('auto-opens the newest file and counts lines per level', async () => {
    render(<LogFilesViewer initialFiles={FILES} />);
    expect(await screen.findByText('worker tick')).toBeTruthy();
    // The plain-text line counts as INFO.
    expect(screen.getByRole('button', { name: 'INFO 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'WARN 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ERROR 1' })).toBeTruthy();
  });

  it('filters by level and by text', async () => {
    render(<LogFilesViewer initialFiles={FILES} />);
    await screen.findByText('worker tick');

    fireEvent.click(screen.getByRole('button', { name: 'INFO 2' }));
    expect(screen.queryByText('worker tick')).toBeNull();
    expect(screen.getByText('bad release')).toBeTruthy();

    fireEvent.change(screen.getByRole('textbox', { name: 'Filter log lines' }), {
      target: { value: 'stalled' },
    });
    expect(screen.queryByText('bad release')).toBeNull();
    expect(screen.getByText('stalled')).toBeTruthy();

    fireEvent.change(screen.getByRole('textbox', { name: 'Filter log lines' }), {
      target: { value: 'nothing-like-this' },
    });
    expect(screen.getByText('No lines match.')).toBeTruthy();
  });

  it('toggles line wrapping', async () => {
    render(<LogFilesViewer initialFiles={FILES} />);
    await screen.findByText('worker tick');
    const wrap = screen.getByRole('button', { name: 'Wrap long lines' });
    expect(wrap.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(wrap);
    expect(wrap.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('worker tick').className).toContain('whitespace-pre-wrap');
  });
});
