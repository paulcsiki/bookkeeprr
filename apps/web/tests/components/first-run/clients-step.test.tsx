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
const qbtSavedInit = {
  host: 'qbt',
  port: 8080,
  username: 'admin',
  password: '****',
  useHttps: false,
};
const suwBlank = {
  enabled: false,
  baseUrl: '',
  authMode: 'none' as const,
  username: '',
  password: '',
  preferredSources: [],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};
const suwSavedInit = { ...suwBlank, enabled: true, baseUrl: 'http://suwayomi:4567' };

/** The Suwayomi form sits behind its "optional" switch. */
function turnOnSuwayomi(): void {
  if (document.querySelector('#suwayomi-url') === null) {
    fireEvent.click(screen.getByRole('switch', { name: 'Use Suwayomi' }));
  }
}

const calls: { url: string; method: string; body: unknown }[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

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
          sources: [
            { id: '0', displayName: 'Local source', lang: 'localsourcelang', isNsfw: false },
            { id: '11', displayName: 'MangaPlus', lang: 'en', isNsfw: false },
          ],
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

function renderAtClients(
  props: { qbt?: boolean; suwayomi?: boolean } = {},
): ReturnType<typeof render> {
  const r = render(
    <OnboardingStage
      adminExists
      paths={writable}
      qbtInitial={props.qbt ? qbtSavedInit : qbtBlank}
      suwayomiInitial={props.suwayomi ? suwSavedInit : suwBlank}
      suwayomiSaved={props.suwayomi ?? false}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
  return r;
}

function nextBtn(): HTMLButtonElement {
  return screen.getByRole('button', { name: /^Continue/ }) as HTMLButtonElement;
}

describe('first-run Download clients step', () => {
  it('shows the Downloads step in the rail and the step eyebrow', () => {
    renderAtClients();
    expect(screen.getByText('Downloads')).toBeTruthy();
    expect(screen.getByText('qBittorrent or Suwayomi')).toBeTruthy();
    expect(screen.getByText('Step 4 of 5')).toBeTruthy();
  });

  it('keeps the Suwayomi form behind its optional switch', () => {
    renderAtClients();
    expect(document.querySelector('#suwayomi-url')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Use Suwayomi' }));
    expect(document.querySelector('#suwayomi-url')).toBeTruthy();
  });

  it('disables Next with a hint when nothing is saved', () => {
    renderAtClients();
    expect(nextBtn().disabled).toBe(true);
    expect(screen.getByText('Connect at least one download client')).toBeTruthy();
  });

  it('enables Next after a Suwayomi-only save and sends enabled + default limits', async () => {
    renderAtClients();
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://suwayomi:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await waitFor(() => expect(nextBtn().disabled).toBe(false));
    const put = calls.find((c) => c.url === '/api/settings/suwayomi' && c.method === 'PUT')!;
    expect(put.body).toMatchObject({
      enabled: true,
      baseUrl: 'http://suwayomi:4567',
      authMode: 'none',
      maxEnqueuePerSeriesPerCycle: 5,
      maxConcurrentDownloads: 3,
    });
    expect(screen.queryByText('Connect at least one download client')).toBeNull();
  });

  it('keeps qBittorrent Save disabled until host and username are filled', () => {
    renderAtClients();
    const save = (): HTMLButtonElement =>
      screen.getByRole('button', { name: /^Save$/ }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(document.querySelector('#host')!, { target: { value: 'qbt' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(document.querySelector('#username')!, { target: { value: '   ' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(document.querySelector('#username')!, { target: { value: 'admin' } });
    expect(save().disabled).toBe(false);
    fireEvent.change(document.querySelector('#host')!, { target: { value: ' ' } });
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(calls.some((c) => c.url === '/api/settings/qbt')).toBe(false);
    expect(nextBtn().disabled).toBe(true);
  });

  it('enables Next after a qBittorrent-only save', async () => {
    renderAtClients();
    fireEvent.change(document.querySelector('#host')!, { target: { value: 'qbt' } });
    fireEvent.change(document.querySelector('#username')!, { target: { value: 'admin' } });
    fireEvent.change(document.querySelector('#password')!, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(nextBtn().disabled).toBe(false));
  });

  it('shows the sources picker after a save, without the Local source', async () => {
    renderAtClients();
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://suwayomi:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await screen.findByText('MangaPlus', undefined, { timeout: 5000 });
    expect(screen.queryByText('Local source')).toBeNull();
  });

  it('re-saves with the picked source', async () => {
    renderAtClients();
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://suwayomi:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await screen.findByText('MangaPlus', undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      const puts = calls.filter((c) => c.url === '/api/settings/suwayomi' && c.method === 'PUT');
      expect(puts.length).toBe(2);
      expect(puts[1]!.body).toMatchObject({ preferredSources: [{ id: '11', name: 'MangaPlus' }] });
    });
  });

  it('Launch lists Suwayomi for a Suwayomi-only install and never calls links', async () => {
    renderAtClients({ suwayomi: true });
    fireEvent.click(nextBtn());
    expect(await screen.findByText('Ready to launch')).toBeTruthy();
    expect(screen.getByText('http://suwayomi:4567 - saved')).toBeTruthy();
    expect(screen.getAllByText('Not set up')).toHaveLength(1);
    expect(calls.some((c) => c.url.includes('/links'))).toBe(false);
  });

  it('Launch lists both clients when both are saved', () => {
    renderAtClients({ qbt: true, suwayomi: true });
    fireEvent.click(nextBtn());
    expect(screen.getByText('qbt:8080 - saved')).toBeTruthy();
    expect(screen.getByText('http://suwayomi:4567 - saved')).toBeTruthy();
  });

  async function saveAndPick(): Promise<void> {
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://suwayomi:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    await screen.findByText('MangaPlus', undefined, { timeout: 5000 });
  }
  type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  const baseFetch = (): FetchFn =>
    (
      globalThis.fetch as unknown as { getMockImplementation: () => FetchFn }
    ).getMockImplementation();
  const puts = (): { body: unknown }[] =>
    calls.filter((c) => c.url === '/api/settings/suwayomi' && c.method === 'PUT');

  it('keeps stored limits instead of resetting them to defaults', async () => {
    const stored = { ...suwSavedInit, maxEnqueuePerSeriesPerCycle: 9, maxConcurrentDownloads: 7 };
    render(
      <OnboardingStage
        adminExists
        paths={writable}
        qbtInitial={qbtBlank}
        suwayomiInitial={stored}
        suwayomiSaved
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Saved$/ }));
    await waitFor(() => expect(puts().length).toBe(1));
    expect(puts()[0]!.body).toMatchObject({
      maxEnqueuePerSeriesPerCycle: 9,
      maxConcurrentDownloads: 7,
    });
  });

  it('a failed save shows the error, not "Settings saved", and disables Next', async () => {
    renderAtClients();
    const ok = baseFetch();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'PUT' ? json({ error: 'nope' }, 500) : ok(input, init),
      ),
    );
    turnOnSuwayomi();
    fireEvent.change(document.querySelector('#suwayomi-url')!, {
      target: { value: 'http://suwayomi:4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Suwayomi$/ }));
    expect(await screen.findByText('nope')).toBeTruthy();
    expect(screen.queryByText('Settings saved')).toBeNull();
    expect(nextBtn().disabled).toBe(true);
  });

  it('a failed picker save rolls the selection back and hides the saved note', async () => {
    renderAtClients();
    await saveAndPick();
    const ok = baseFetch();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'PUT' ? json({ error: 'nope' }, 500) : ok(input, init),
      ),
    );
    const box = screen.getByRole('checkbox');
    fireEvent.click(box);
    expect(await screen.findByText('nope')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false'),
    );
    expect(screen.queryByText('Settings saved')).toBeNull();
  });

  it('ignores picker changes while a save is in flight', async () => {
    renderAtClients();
    await saveAndPick();
    const ok = baseFetch();
    let release: () => void = () => {};
    const gate = new Promise<void>((res) => (release = res));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') await gate;
        return ok(input, init);
      }),
    );
    const before = puts().length;
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(screen.getByRole('checkbox').matches(':disabled')).toBe(true));
    fireEvent.click(screen.getByRole('checkbox'));
    release();
    await waitFor(() => expect(screen.getByRole('checkbox').matches(':disabled')).toBe(false));
    expect(calls.filter((c) => c.method === 'PUT').length).toBe(before + 1);
  });
});
