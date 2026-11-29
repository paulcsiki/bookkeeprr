/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { toastSuccess, toastError } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));

import { SubscribeButton } from '@/app/(app)/calendar/SubscribeDialog';

const FEED = {
  token: 'secret-1',
  url: 'https://books.example/api/calendar/feed.ics?token=secret-1',
  webcalUrl: 'webcal://books.example/api/calendar/feed.ics?token=secret-1',
};
const ROTATED = {
  token: 'secret-2',
  url: 'https://books.example/api/calendar/feed.ics?token=secret-2',
  webcalUrl: 'webcal://books.example/api/calendar/feed.ics?token=secret-2',
};

const fetchMock = vi.fn();
const writeText = vi.fn(async () => undefined);

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async (_url: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === 'POST' ? ROTATED : FEED), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  writeText.mockClear();
  toastSuccess.mockClear();
  toastError.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openDialog(): Promise<void> {
  render(<SubscribeButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
  await screen.findByTestId('cal-subscribe-url');
}

describe('Calendar Subscribe', () => {
  it('fetches the feed link only once the dialog opens', async () => {
    render(<SubscribeButton />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await screen.findByTestId('cal-subscribe-url');
    expect(fetchMock).toHaveBeenCalledWith('/api/calendar/feed', expect.anything());
  });

  it('shows the link with the private key masked and copies the full link', async () => {
    await openDialog();
    const shown = screen.getByTestId('cal-subscribe-url').textContent ?? '';
    expect(shown).toContain('books.example/api/calendar/feed.ics?token=');
    expect(shown).not.toContain('secret-1');
    fireEvent.click(screen.getByRole('button', { name: 'Copy calendar link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FEED.url));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Calendar link copied'));
    expect(screen.queryByTestId('cal-subscribe-manual')).toBeNull();
  });

  it('reveals the full link to copy by hand when there is no clipboard (plain http)', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await openDialog();
    expect(screen.queryByTestId('cal-subscribe-manual')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy calendar link' }));
    const field = (await screen.findByTestId('cal-subscribe-manual')) as HTMLInputElement;
    expect(field.value).toBe(FEED.url);
    expect(field.readOnly).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/copy it manually/i);
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('reveals the full link when the clipboard write is refused', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    await openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Copy calendar link' }));
    const field = (await screen.findByTestId('cal-subscribe-manual')) as HTMLInputElement;
    expect(field.value).toBe(FEED.url);
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('hides the revealed link again once the dialog is closed and reopened', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Copy calendar link' }));
    await screen.findByTestId('cal-subscribe-manual');

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('cal-subscribe-url')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await screen.findByTestId('cal-subscribe-url');
    // Not shown unprompted, and initial focus does not land in it.
    expect(screen.queryByTestId('cal-subscribe-manual')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect((document.activeElement as HTMLElement | null)?.dataset.testid).not.toBe(
      'cal-subscribe-manual',
    );
  });

  it('keeps the calendar links inert until the feed has loaded', async () => {
    let release: () => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(new Response(JSON.stringify(FEED), { status: 200 }));
        }),
    );
    render(<SubscribeButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    // Not links yet: no href to follow (a '#' would navigate or open a tab).
    expect(screen.queryByRole('link', { name: /Open in calendar app/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Add to Google Calendar/ })).toBeNull();
    const app = screen.getByText('Open in calendar app').closest('[aria-disabled]');
    const google = screen.getByText('Add to Google Calendar').closest('[aria-disabled]');
    expect(app?.getAttribute('aria-disabled')).toBe('true');
    expect(google?.getAttribute('aria-disabled')).toBe('true');
    expect(app?.hasAttribute('href')).toBe(false);
    expect(google?.hasAttribute('href')).toBe(false);
    expect(app?.className).toContain('pointer-events-none');
    release();
    await screen.findByTestId('cal-subscribe-url');
    expect(screen.getByRole('link', { name: /Open in calendar app/ }).getAttribute('href')).toBe(
      FEED.webcalUrl,
    );
  });

  it('offers the calendar app and Google Calendar', async () => {
    await openDialog();
    expect(screen.getByRole('link', { name: /Open in calendar app/ }).getAttribute('href')).toBe(
      FEED.webcalUrl,
    );
    expect(screen.getByRole('link', { name: /Add to Google Calendar/ }).getAttribute('href')).toBe(
      `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(FEED.webcalUrl)}`,
    );
  });

  it('asks before making a new link, warning that subscriptions stop updating', async () => {
    await openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Make a new link' }));
    expect(screen.getByText(/stops working in every calendar subscribed to it/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/stops working in every calendar subscribed to it/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Make a new link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make a new link' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/calendar/feed',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Open in calendar app/ }).getAttribute('href')).toBe(
        ROTATED.webcalUrl,
      ),
    );
    expect(toastSuccess).toHaveBeenCalledWith('New calendar link', expect.anything());
  });

  it('explains a failed load and retries', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    render(<SubscribeButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await screen.findByText(/Couldn't get your calendar link/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('cal-subscribe-url');
  });
});
