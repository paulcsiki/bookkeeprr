/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OnboardingStage } from '@/app/first-run/OnboardingStage';
import type { FirstRunPaths } from '@/server/first-run/paths';

const writable: FirstRunPaths = {
  configDir: { path: '/config', status: 'writable' },
  mediaRoot: { path: '/media', status: 'writable' },
  configEnvSet: true,
  mediaEnvSet: true,
};
const qbtBlank = { host: '', port: 8080, username: '', password: '', useHttps: false };
const suwA = {
  enabled: true,
  baseUrl: 'http://a:4567',
  authMode: 'none' as const,
  username: '',
  password: '',
  preferredSources: [],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

/** The Suwayomi form sits behind its "optional" switch. */
function turnOnSuwayomi(): void {
  if (document.querySelector('#suwayomi-url') === null) {
    fireEvent.click(screen.getByRole('switch', { name: 'Use Suwayomi' }));
  }
}

const calls: { url: string; method: string; body: unknown }[] = [];
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (url.startsWith('/api/settings/suwayomi/sources')) {
        return json({
          sources: [{ id: '11', displayName: 'MangaPlus', lang: 'en', isNsfw: false }],
        });
      }
      return json({ ok: true });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAtClients(suwayomi: boolean): void {
  render(
    <OnboardingStage
      adminExists
      paths={writable}
      qbtInitial={qbtBlank}
      suwayomiInitial={suwayomi ? suwA : { ...suwA, enabled: false, baseUrl: '' }}
      suwayomiSaved={suwayomi}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
}

async function backAndReturn(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: /^Back$/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Continue$/i }));
  await screen.findByText('Step 4 of 5');
}

describe('first-run clients step remount keeps what was saved', () => {
  it('Suwayomi: returning shows the saved connection, and a picker save does not write the page-load one back', async () => {
    renderAtClients(true);
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://b:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Saved$/ })).toBeTruthy());
    await backAndReturn();
    expect((document.querySelector('#suwayomi-url') as HTMLInputElement).value).toBe(
      'http://b:4567',
    );
  });

  it('qBittorrent: returning shows the saved host, not the page-load one', async () => {
    renderAtClients(false);
    fireEvent.change(document.querySelector('#host')!, { target: { value: 'qbt-new' } });
    fireEvent.change(document.querySelector('#username')!, { target: { value: 'admin' } });
    fireEvent.change(document.querySelector('#password')!, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/settings/qbt' && c.method === 'PUT')).toBe(true),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /^Continue/ })).toBeTruthy());
    await backAndReturn();
    expect((document.querySelector('#host') as HTMLInputElement).value).toBe('qbt-new');
  });

  it('Suwayomi: inputs are disabled while a save is in flight', async () => {
    let release: () => void = () => undefined;
    let started = false;
    (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/settings/suwayomi' && init?.method === 'PUT') {
          started = true;
          await new Promise<void>((r) => {
            release = r;
          });
        }
        return json({ ok: true, sources: [] });
      },
    );
    renderAtClients(false);
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://a:1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await waitFor(() => expect(started).toBe(true));
    expect(document.querySelector('#suwayomi-url')!.matches(':disabled')).toBe(true);
    release();
    await waitFor(() =>
      expect(document.querySelector('#suwayomi-url')!.matches(':disabled')).toBe(false),
    );
  });
});

describe('first-run Next follows what is persisted, not draft dirtiness', () => {
  const next = (): HTMLButtonElement =>
    screen.getByRole('button', { name: /^Continue/ }) as HTMLButtonElement;

  it('qBittorrent: an unsaved edit after a save keeps Next enabled across Back and return', async () => {
    renderAtClients(false);
    fireEvent.change(document.querySelector('#host')!, { target: { value: 'qbt-new' } });
    fireEvent.change(document.querySelector('#username')!, { target: { value: 'admin' } });
    fireEvent.change(document.querySelector('#password')!, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(next().disabled).toBe(false));
    fireEvent.change(document.querySelector('#host')!, { target: { value: 'qbt-edited' } });
    expect(next().disabled).toBe(false);
    await backAndReturn();
    expect((document.querySelector('#host') as HTMLInputElement).value).toBe('qbt-new');
    expect(next().disabled).toBe(false);
  });

  it('Suwayomi: an unsaved edit after a save keeps Next enabled and the picker visible', async () => {
    renderAtClients(false);
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://a:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await waitFor(() => expect(next().disabled).toBe(false));
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://edited:4567' },
    });
    expect(next().disabled).toBe(false);
    await backAndReturn();
    expect((document.querySelector('#suwayomi-url') as HTMLInputElement).value).toBe(
      'http://a:4567',
    );
    expect(next().disabled).toBe(false);
    expect(await screen.findByText('MangaPlus')).toBeTruthy();
  });
});

describe('first-run Suwayomi connection test results', () => {
  type Resolver = (r: Response) => void;
  function stubTests(): Resolver[] {
    const pending: Resolver[] = [];
    (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/settings/suwayomi/test')
          return new Promise<Response>((r) => pending.push(r));
        return json({ ok: true, sources: [] });
      },
    );
    return pending;
  }
  const testBtn = (): HTMLElement => screen.getByRole('button', { name: /^Test connection$/ });
  const OK = { ok: true, version: 'v2.4', sourceCount: 3, downloadAsCbz: true };

  it('a response for a URL that was since edited is discarded', async () => {
    const pending = stubTests();
    renderAtClients(false);
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, { target: { value: 'http://a:1' } });
    fireEvent.click(testBtn());
    await waitFor(() => expect(pending).toHaveLength(1));
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, { target: { value: 'http://b:2' } });
    pending[0]!(json(OK));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Connection OK/)).toBeNull();
  });

  it('an older response cannot overwrite a newer test', async () => {
    const pending = stubTests();
    renderAtClients(false);
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, { target: { value: 'http://a:1' } });
    fireEvent.click(testBtn());
    await waitFor(() => expect(pending).toHaveLength(1));
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, { target: { value: 'http://b:2' } });
    fireEvent.click(testBtn());
    await waitFor(() => expect(pending).toHaveLength(2));
    pending[1]!(json(OK));
    expect(await screen.findByText(/Connection OK/)).toBeTruthy();
    pending[0]!(json({ ok: false, error: 'old failure' }, 502));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/old failure/)).toBeNull();
    expect(screen.getByText(/Connection OK/)).toBeTruthy();
  });
});
