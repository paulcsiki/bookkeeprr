/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AddDialogProvider, useAddDialog } from '@/components/add/AddDialogProvider';
import { ComicAddSheet } from '@/app/(app)/add/ComicAddSheet';
import { LightNovelAddSheet } from '@/app/(app)/add/LightNovelAddSheet';
import { EbookSingleSheet } from '@/app/(app)/add/ebook/EbookSingleSheet';
import { AudiobookAddSheet } from '@/app/(app)/add/audiobook/AudiobookAddSheet';
import { apiFetch } from '@/lib/api-fetch';

const nav = vi.hoisted(() => ({ pathname: '/a' }));
vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => nav.pathname,
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/add/AddDialog', () => ({
  AddDialog: ({ open }: { open: boolean }) => (open ? <div>dialog-open</div> : null),
}));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  nav.pathname = '/a';
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
    if (url === '/api/series' && init?.method === 'POST') return json({ id: 7 }, 201);
    return json({}, 404);
  });
});

function Opener(): React.JSX.Element {
  const { open } = useAddDialog();
  return <button onClick={() => open()}>open</button>;
}

describe('AddDialogProvider', () => {
  it('closes when the pathname changes', async () => {
    const ui = (): React.JSX.Element => (
      <AddDialogProvider>
        <Opener />
      </AddDialogProvider>
    );
    const { rerender } = render(ui());
    fireEvent.click(screen.getByText('open'));
    expect(screen.getByText('dialog-open')).toBeTruthy();
    rerender(ui());
    expect(screen.getByText('dialog-open')).toBeTruthy();
    nav.pathname = '/library/7';
    rerender(ui());
    await waitFor(() => expect(screen.queryByText('dialog-open')).toBeNull());
  });
});

function wrap(node: React.ReactNode): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

async function addAndExpect(label: string, title: string, onClose: () => void): Promise<void> {
  const btn = await screen.findByRole('button', { name: label });
  await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(btn);
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect((toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe(
    `Added "${title}"`,
  );
  expect(onClose).toHaveBeenCalled();
}

describe('per-type sheets toast and close on add', () => {
  it('comic', async () => {
    const onClose = vi.fn();
    wrap(
      <ComicAddSheet
        hit={{ name: 'Saga', publisher: null, startYear: 2012 } as never}
        onClose={onClose}
      />,
    );
    await addAndExpect('Add to library', 'Saga', onClose);
  });
  it('light novel', async () => {
    const onClose = vi.fn();
    wrap(
      <LightNovelAddSheet
        hit={{ anilistId: null, titleEnglish: 'Overlord', novelUpdatesSlug: 'overlord' } as never}
        onClose={onClose}
      />,
    );
    await addAndExpect('Add to library', 'Overlord', onClose);
  });
  it('ebook', async () => {
    const onClose = vi.fn();
    wrap(<EbookSingleSheet hit={{ title: 'Dune', author: null } as never} onClose={onClose} />);
    await addAndExpect('Add', 'Dune', onClose);
  });
  it('audiobook', async () => {
    const onClose = vi.fn();
    wrap(
      <AudiobookAddSheet hit={{ title: 'Hyperion', author: null } as never} onClose={onClose} />,
    );
    await addAndExpect('Add', 'Hyperion', onClose);
  });
});
