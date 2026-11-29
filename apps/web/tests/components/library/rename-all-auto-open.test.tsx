/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RenameAllButton } from '@/components/library/RenameAllButton';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderButton(props: Parameters<typeof RenameAllButton>[0]): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ series: [], seriesChanged: 0, totalChanges: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RenameAllButton {...props} />
    </QueryClientProvider>,
  );
}

describe('RenameAllButton deep link', () => {
  it('opens the preview dialog when autoOpen is set and reports it', async () => {
    const onAutoOpened = vi.fn();
    renderButton({ autoOpen: true, onAutoOpened });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(onAutoOpened).toHaveBeenCalledTimes(1);
  });

  it('stays closed by default', () => {
    renderButton({});
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
