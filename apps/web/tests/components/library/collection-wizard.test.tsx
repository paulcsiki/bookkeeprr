/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CollectionWizard } from '@/components/library/CollectionWizard';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const candidate = {
  source: 'openlibrary',
  contentType: 'ebook',
  externalId: 'OL1',
  name: 'Dark Materials',
  coverUrl: null,
  description: 'A trilogy',
  totalBooks: 3,
  entries: [],
  matchedSeriesIds: [1],
};

function renderWizard(mode: 'convert' | 'match' = 'convert'): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CollectionWizard
        open
        onOpenChange={vi.fn()}
        mode={mode}
        contentType="ebook"
        titles={[
          { id: 1, title: 'Northern Lights' },
          { id: 2, title: 'Subtle Knife' },
        ]}
        current={{ id: 7, name: 'Old name', description: null, coverUrl: null }}
      />
    </QueryClientProvider>,
  );
}

describe('CollectionWizard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('preselects the top candidate and converts with it', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/book-series/match-candidates') return json({ candidates: [candidate] });
      if (url === '/api/book-series/convert')
        return json({ bookSeriesId: 5, merged: false, moved: [] });
      return json({}, 404);
    });
    renderWizard();
    await screen.findByTestId('collection-candidate-0');
    fireEvent.click(screen.getByTestId('collection-wizard-next'));
    fireEvent.click(screen.getByTestId('collection-wizard-confirm'));
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/book-series/convert',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const call = mockFetch.mock.calls.find((c) => c[0] === '/api/book-series/convert')!;
    expect(JSON.parse(call[1].body)).toEqual({ seriesIds: [1, 2], candidate });
  });

  it('shows the server message when every provider is unavailable', async () => {
    mockFetch.mockImplementation(async () =>
      json(
        { error: 'The metadata providers could not be reached.', code: 'providers-unavailable' },
        422,
      ),
    );
    renderWizard();
    const empty = await screen.findByTestId('collection-wizard-empty');
    expect(empty.textContent).toContain('The metadata providers could not be reached.');
  });

  it('converts into an existing collection the admin picks', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/book-series/match-candidates') return json({ candidates: [candidate] });
      if (url.startsWith('/api/book-series?'))
        return json({ bookSeries: [{ id: 9, name: 'Hand Made' }] });
      if (url === '/api/book-series/convert')
        return json({ bookSeriesId: 9, merged: true, moved: [] });
      return json({}, 404);
    });
    renderWizard();
    await screen.findByTestId('collection-candidate-0');
    fireEvent.click(screen.getByTestId('collection-add-to-existing'));
    const select = await screen.findByTestId('collection-existing-select');
    await screen.findByRole('option', { name: 'Hand Made' });
    fireEvent.change(select, { target: { value: '9' } });
    fireEvent.click(screen.getByTestId('collection-wizard-next'));
    fireEvent.click(screen.getByTestId('collection-wizard-confirm'));
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/book-series/convert',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const call = mockFetch.mock.calls.find((c) => c[0] === '/api/book-series/convert')!;
    expect(JSON.parse(call[1].body)).toEqual({ seriesIds: [1, 2], targetBookSeriesId: 9 });
  });

  it('keeps manual creation usable when the providers fail', async () => {
    mockFetch.mockImplementation(async (url: string) =>
      url === '/api/book-series/match-candidates'
        ? json({ error: 'providers failed' }, 422)
        : json({ bookSeriesId: 5, merged: false, moved: [] }),
    );
    renderWizard();
    await screen.findByTestId('collection-wizard-empty');
    fireEvent.click(screen.getByTestId('collection-create-without-matching'));
    fireEvent.change(screen.getByLabelText('Collection name'), { target: { value: 'My saga' } });
    fireEvent.click(screen.getByTestId('collection-wizard-next'));
    fireEvent.click(screen.getByTestId('collection-wizard-confirm'));
    await waitFor(() => {
      const call = mockFetch.mock.calls.find((c) => c[0] === '/api/book-series/convert')!;
      expect(JSON.parse(call[1].body)).toEqual({ seriesIds: [1, 2], manualName: 'My saga' });
    });
  });

  it('match mode applies the candidate to the collection and offers no manual row', async () => {
    mockFetch.mockImplementation(async (url: string) =>
      url === '/api/book-series/match-candidates' ? json({ candidates: [candidate] }) : json({}),
    );
    renderWizard('match');
    await screen.findByTestId('collection-candidate-0');
    expect(screen.queryByTestId('collection-create-without-matching')).toBeNull();
    fireEvent.click(screen.getByTestId('collection-wizard-next'));
    expect(screen.getByTestId('collection-wizard-overwrite').textContent).toContain('Old name');
    fireEvent.click(screen.getByTestId('collection-wizard-confirm'));
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/book-series/7/match',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
