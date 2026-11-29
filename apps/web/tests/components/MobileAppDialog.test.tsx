/** @vitest-environment jsdom */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MobileAppDialog } from '@/components/shell/MobileAppDialog';

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn(async (text: string) => `data:image/png;base64,${btoa(text)}`) },
}));

const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch: apiFetchMock }));

function json(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as unknown as Response;
}

type Routes = {
  mint?: () => Response;
  status?: () => Response;
};

/** Route the mocked apiFetch by URL: mint vs status. */
function route({ mint, status }: Routes): void {
  let n = 0;
  apiFetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/mobile/pair-code/status') {
      return status ? status() : json({ status: 'pending', device: null });
    }
    if (url === '/api/mobile/pair-code/revoke') return json({ ok: true });
    n += 1;
    return mint
      ? mint()
      : json({
          code: `code-${n}`,
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        });
  });
}

function mintCalls(): unknown[][] {
  return apiFetchMock.mock.calls.filter((c) => c[0] === '/api/mobile/pair-code');
}

function revokeCalls(): unknown[][] {
  return apiFetchMock.mock.calls.filter((c) => c[0] === '/api/mobile/pair-code/revoke');
}

async function qrPayload(): Promise<string> {
  const img = (await screen.findByAltText(/sign-in QR code/i)) as HTMLImageElement;
  return atob(img.src.split('base64,')[1]!);
}

beforeEach(() => {
  apiFetchMock.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

describe('MobileAppDialog', () => {
  it('mints a pairing code on open and renders the QR with the same pairing link', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/api/mobile/pair-code', { method: 'POST' }),
    );
    const payload = await qrPayload();
    expect(payload).toContain('bookkeeprr://pair?u=');
    expect(payload).toContain(`u=${encodeURIComponent(window.location.origin)}`);
    expect(payload).toContain('c=code-1');
    expect(screen.getByTestId('pair-countdown').textContent).toMatch(/^[45]:\d\d$/);
  });

  it('shows both store badges in one row with the real store links', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    const row = screen.getByTestId('store-badges');
    expect(row.className).toContain('flex-nowrap');
    expect(
      within(row)
        .getByRole('link', { name: /App Store/i })
        .getAttribute('href'),
    ).toBe('https://apps.apple.com/ie/app/bookkeeprr/id6773873313');
    expect(
      within(row)
        .getByRole('link', { name: /Google Play/i })
        .getAttribute('href'),
    ).toBe('https://play.google.com/store/apps/details?id=com.bookkeeprr.app');
    expect(within(row).getAllByRole('link')).toHaveLength(2);
  });

  it('warns that a phone cannot reach localhost', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    // jsdom's origin is localhost.
    expect(screen.getByTestId('pair-url-hint').textContent).toMatch(/can't reach localhost/);
  });

  it('Change re-renders the QR with the new address, remembers it, and does not mint again', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    fireEvent.click(screen.getByRole('button', { name: 'Change server address' }));
    fireEvent.change(screen.getByLabelText('Server address'), {
      target: { value: 'https://bk.example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use this address' }));
    await waitFor(async () =>
      expect(await qrPayload()).toContain('u=https%3A%2F%2Fbk.example.com'),
    );
    expect(screen.getByTestId('pair-server-url').textContent).toBe('https://bk.example.com');
    expect(screen.getByTestId('pair-url-hint').textContent).toMatch(/Tailscale/);
    expect(window.localStorage.getItem('bookkeeprr-pair-server-url')).toBe(
      'https://bk.example.com',
    );
    expect(mintCalls()).toHaveLength(1);
  });

  it('rejects an address without a scheme and keeps the old one', async () => {
    route({});
    window.localStorage.setItem('bookkeeprr-pair-server-url', 'https://good.example.com');
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    fireEvent.click(screen.getByRole('button', { name: 'Change server address' }));
    fireEvent.change(screen.getByLabelText('Server address'), {
      target: { value: 'bk.example.com' },
    });
    expect(screen.getByTestId('pair-url-hint').textContent).toMatch(/http:\/\/ or https:\/\//);
    expect(
      (screen.getByRole('button', { name: 'Use this address' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await qrPayload()).toContain('u=https%3A%2F%2Fgood.example.com');
    expect(window.localStorage.getItem('bookkeeprr-pair-server-url')).toBe(
      'https://good.example.com',
    );
  });

  it('surfaces a mint failure with a retry that mints again', async () => {
    let fail = true;
    route({
      mint: () =>
        fail
          ? json({}, false)
          : json({ code: 'code-two', expires_at: new Date(Date.now() + 300_000).toISOString() }),
    });
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    expect(await screen.findByText(/could not create a sign-in code/i)).toBeTruthy();
    expect(screen.queryByAltText(/sign-in QR code/i)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await qrPayload()).toContain('c=code-two');
  });

  it('an expired code shows Code expired; New code mints a replacement', async () => {
    let n = 0;
    route({
      mint: () => {
        n += 1;
        return json({
          code: `code-${n}`,
          // The first code is already past its expiry.
          expires_at: new Date(Date.now() + (n === 1 ? -1000 : 300_000)).toISOString(),
        });
      },
    });
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    expect(await screen.findByText('Code expired')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New code' }));
    await waitFor(() => expect(mintCalls()).toHaveLength(2));
    expect(mintCalls()[1]![1]).toMatchObject({ body: JSON.stringify({ replaces: 'code-1' }) });
    await waitFor(() => expect(screen.queryByText('Code expired')).toBeNull());
    expect(await qrPayload()).toContain('c=code-2');
  });

  it('New code is available while a code is still valid and revokes the current one', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    expect(await qrPayload()).toContain('c=code-1');
    fireEvent.click(screen.getByRole('button', { name: 'New code' }));
    await waitFor(() => expect(mintCalls()).toHaveLength(2));
    expect(mintCalls()[1]![1]).toMatchObject({ body: JSON.stringify({ replaces: 'code-1' }) });
    await waitFor(async () => expect(await qrPayload()).toContain('c=code-2'));
  });

  it('follows the code to scanned and then signed in, naming the device', async () => {
    let state: 'scanned' | 'done' = 'scanned';
    route({ status: () => json({ status: state, device: 'Pixel 9' }) });
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    expect(await screen.findByText('Signing in...', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Pixel 9 scanned the code/);
    state = 'done';
    expect(await screen.findByText('Signed in', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Pixel 9 is signed in/);
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    // The address editor is gone once signed in.
    expect(screen.queryByTestId('pair-server-url')).toBeNull();
  }, 10_000);

  it('a failed sign-in stops "Signing in..." and says why, with a new code offered', async () => {
    let state: 'scanned' | 'failed' = 'scanned';
    route({
      status: () =>
        json(
          state === 'failed'
            ? { status: 'failed', device: 'Pixel 9', reason: 'must_change_password' }
            : { status: 'scanned', device: 'Pixel 9' },
        ),
    });
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    expect(await screen.findByText('Signing in...', {}, { timeout: 4000 })).toBeTruthy();
    state = 'failed';
    expect(await screen.findByText('Not signed in', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText('Signing in...')).toBeNull();
    expect(screen.getByRole('alert').textContent).toMatch(/temporary password/i);
    fireEvent.click(screen.getByRole('button', { name: 'New code' }));
    await waitFor(() => expect(mintCalls()).toHaveLength(2));
  }, 10_000);

  it('closing while waiting revokes the current code once, with keepalive', async () => {
    route({});
    const { rerender } = render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    rerender(<MobileAppDialog open={false} onOpenChange={() => {}} />);
    await waitFor(() => expect(revokeCalls()).toHaveLength(1));
    const [, init] = revokeCalls()[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ code: 'code-1' });
    expect(init.keepalive).toBe(true);
    cleanup();
    expect(revokeCalls()).toHaveLength(1);
  });

  it('unmounting while waiting and pagehide also revoke', async () => {
    route({});
    const { unmount } = render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    window.dispatchEvent(new Event('pagehide'));
    expect(revokeCalls()).toHaveLength(1);
    unmount();
    expect(revokeCalls()).toHaveLength(2);
  });

  it('closing after done or expired sends no revoke', async () => {
    route({ status: () => json({ status: 'done', device: 'Pixel 9' }) });
    const { rerender } = render(<MobileAppDialog open onOpenChange={() => {}} />);
    await screen.findByText(/Pixel 9/, {}, { timeout: 4000 });
    rerender(<MobileAppDialog open={false} onOpenChange={() => {}} />);
    expect(revokeCalls()).toHaveLength(0);

    apiFetchMock.mockReset();
    route({ status: () => json({ status: 'expired', device: null }) });
    const second = render(<MobileAppDialog open onOpenChange={() => {}} />);
    await screen.findByText(/Code expired/i, {}, { timeout: 4000 });
    second.rerender(<MobileAppDialog open={false} onOpenChange={() => {}} />);
    expect(revokeCalls()).toHaveLength(0);
  }, 12_000);

  it('New code replaces the code without a separate revoke call', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    await qrPayload();
    fireEvent.click(screen.getByRole('button', { name: /new code/i }));
    await waitFor(() => expect(mintCalls()).toHaveLength(2));
    expect(JSON.parse((mintCalls()[1]![1] as RequestInit).body as string)).toEqual({
      replaces: 'code-1',
    });
    expect(revokeCalls()).toHaveLength(0);
  });

  it('does not mint while closed', () => {
    route({});
    render(<MobileAppDialog open={false} onOpenChange={() => {}} />);
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('keeps the security note in the footer', async () => {
    route({});
    render(<MobileAppDialog open onOpenChange={() => {}} />);
    expect(screen.getByRole('note').textContent).toMatch(
      /Anyone who scans this code signs in as you/,
    );
  });
});
