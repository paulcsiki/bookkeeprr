/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzePw } from '@/app/first-run/pw-score';

describe('analyzePw', () => {
  it('level 0 / not strong for empty', () => {
    const r = analyzePw('');
    expect(r.level).toBe(0);
    expect(r.strong).toBe(false);
    expect(r.label).toBe('');
  });
  it('weak (level 1) for a short password', () => expect(analyzePw('abc').level).toBe(1));
  it('strong (level 3) for a long mixed password', () => {
    const r = analyzePw('Abcdef12!@#$');
    expect(r.level).toBe(3);
    expect(r.strong).toBe(true);
    expect(r.label).toBe('Strong');
  });
  it('rises with length + variety', () => {
    expect(analyzePw('abcdefgh').level).toBeLessThanOrEqual(analyzePw('Abcdefg1!').level);
  });
  it('surfaces the single most-impactful next step', () => {
    expect(analyzePw('').hint).toMatch(/at least 8/i);
    expect(analyzePw('abc').hint).toMatch(/more character/i); // below the 8-char minimum
    expect(analyzePw('abcdefgh').hint).toMatch(/upper.*lowercase/i); // ≥8 but not mixed
    expect(analyzePw('Abcdefgh').hint).toMatch(/number/i); // mixed but no digit
    expect(analyzePw('Abcdefg1').hint).toMatch(/symbol/i); // digit but no symbol
    expect(analyzePw('Abcdef12!@#$').hint).toMatch(/all set/i); // everything met
    expect(analyzePw('Abcdef12!@#$').hint).not.toMatch(/[\u2013\u2014]/); // plain hyphens only
  });
  it('does not nag once the four basics are met, even under 12 chars (regression)', () => {
    const r = analyzePw('Abcdefg1!'); // 9 chars: mixed case + number + symbol
    expect(r.level).toBe(3);
    expect(r.strong).toBe(true);
    expect(r.hint).toMatch(/all set/i);
    expect(r.hint).not.toMatch(/reach strong/i);
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { OnboardingStage } from '@/app/first-run/OnboardingStage';
import type { FirstRunPaths } from '@/server/first-run/paths';

const writable: FirstRunPaths = {
  configDir: { path: '/config', status: 'writable' },
  mediaRoot: { path: '/media', status: 'writable' },
  configEnvSet: true,
  mediaEnvSet: true,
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
const qbtBlank = { host: '', port: 8080, username: '', password: '', useHttps: false };
const qbtSaved = { host: 'qbt', port: 8080, username: 'admin', password: '****', useHttps: false };

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let respond: (url: string, method: string) => Response;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  calls = [];
  respond = () => json({ ok: true });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return respond(url, method);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stage(
  props: Partial<React.ComponentProps<typeof OnboardingStage>> = {},
): ReturnType<typeof render> {
  return render(
    <OnboardingStage
      adminExists={false}
      paths={writable}
      qbtInitial={qbtBlank}
      suwayomiInitial={suwBlank}
      suwayomiSaved={false}
      {...props}
    />,
  );
}

const cont = (): HTMLButtonElement =>
  screen.getByRole('button', { name: /^(Continue|Get started)/ }) as HTMLButtonElement;
const reason = (): string => screen.getByTestId('blocked-reason').textContent ?? '';
const railStep = (title: string): HTMLElement => {
  const rail = screen.getByRole('list', { name: 'Setup steps' });
  return within(rail).getByText(title).closest('button')!;
};

describe('first-run wizard: steps and rail', () => {
  it('starts on Welcome with five steps, the later ones locked', () => {
    stage();
    expect(screen.getByText("Let's set up your library")).toBeTruthy();
    expect(screen.getByText('Step 1 of 5')).toBeTruthy();
    expect(railStep('Welcome').getAttribute('data-state')).toBe('current');
    for (const t of ['Your account', 'Storage', 'Downloads', 'Launch']) {
      expect(railStep(t).getAttribute('data-state')).toBe('locked');
      expect((railStep(t) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.queryByRole('button', { name: /Back/ })).toBeNull();
  });

  it('renders Get started disabled before hydration so an early click is not a dead click', () => {
    const html = renderToString(
      <OnboardingStage
        adminExists={false}
        paths={writable}
        qbtInitial={qbtBlank}
        suwayomiInitial={suwBlank}
        suwayomiSaved={false}
      />,
    );
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*Get started/);
  });

  it('Get started is enabled once hydrated', () => {
    stage();
    expect(cont().disabled).toBe(false);
  });

  it('Get started goes to the account step and marks Welcome done', () => {
    stage();
    fireEvent.click(cont());
    expect(screen.getByText('Create your admin account')).toBeTruthy();
    expect(document.querySelector('#admin-email')).toBeTruthy();
    expect(railStep('Welcome').getAttribute('data-state')).toBe('done');
    fireEvent.click(railStep('Welcome'));
    expect(screen.getByText("Let's set up your library")).toBeTruthy();
  });

  it('skips to Storage with Welcome and Your account done when an admin exists', () => {
    stage({ adminExists: true, adminName: 'alice@example.com' });
    expect(screen.getByText('Where your files live')).toBeTruthy();
    expect(railStep('Your account').getAttribute('data-state')).toBe('done');
    fireEvent.click(railStep('Your account'));
    expect(screen.getByText('Admin account created')).toBeTruthy();
    expect(screen.getByText('alice@example.com')).toBeTruthy();
    expect(document.querySelector('#admin-email')).toBeNull();
  });
});

describe('first-run wizard: your account', () => {
  it('explains why Continue is disabled until the form is valid', () => {
    stage();
    fireEvent.click(cont());
    expect(cont().disabled).toBe(true);
    expect(reason()).toBe('Enter your email');
    fireEvent.change(document.querySelector('#admin-email')!, { target: { value: 'nope' } });
    expect(reason()).toBe('Enter a valid email address');
    fireEvent.change(document.querySelector('#admin-email')!, {
      target: { value: 'admin@example.com' },
    });
    fireEvent.change(document.querySelector('#admin-password')!, { target: { value: 'short' } });
    expect(reason()).toBe('Use at least 8 characters for the password');
    fireEvent.change(document.querySelector('#admin-password')!, {
      target: { value: 'Hunter-22x' },
    });
    fireEvent.change(document.querySelector('#admin-confirm')!, { target: { value: 'Hunter' } });
    expect(reason()).toBe('The passwords need to match');
    expect(screen.getByText("Doesn't match yet.")).toBeTruthy();
    fireEvent.change(document.querySelector('#admin-confirm')!, {
      target: { value: 'Hunter-22x' },
    });
    expect(reason()).toBe('');
    expect(cont().disabled).toBe(false);
    expect(screen.getByTestId('pw-strength').getAttribute('data-level')).toBe('3');
  });

  it('creates the admin on Continue and shows the step read-only afterwards', async () => {
    respond = () => json({ user: { id: 1 } }, 201);
    stage();
    fireEvent.click(cont());
    fireEvent.change(document.querySelector('#admin-email')!, {
      target: { value: 'admin@example.com' },
    });
    fireEvent.change(document.querySelector('#admin-password')!, { target: { value: 'hunter22' } });
    fireEvent.change(document.querySelector('#admin-confirm')!, { target: { value: 'hunter22' } });
    fireEvent.click(cont());
    expect(await screen.findByText('Where your files live')).toBeTruthy();
    expect(calls[0]).toEqual({
      url: '/api/auth/register-first-admin',
      method: 'POST',
      body: { email: 'admin@example.com', password: 'hunter22' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(screen.getByText('Admin account created')).toBeTruthy();
    expect(cont().disabled).toBe(false);
  });

  it('shows the server error and stays put when creating fails', async () => {
    respond = () => json({ message: 'First admin already registered' }, 409);
    stage();
    fireEvent.click(cont());
    fireEvent.change(document.querySelector('#admin-email')!, {
      target: { value: 'admin@example.com' },
    });
    fireEvent.change(document.querySelector('#admin-password')!, { target: { value: 'hunter22' } });
    fireEvent.change(document.querySelector('#admin-confirm')!, { target: { value: 'hunter22' } });
    fireEvent.click(cont());
    expect((await screen.findByRole('alert')).textContent).toMatch(/already registered/);
    expect(screen.getByText('Create your admin account')).toBeTruthy();
  });
});

describe('first-run wizard: storage', () => {
  it('Continue is enabled when both paths are writable, with a writable mark per type', () => {
    stage({ adminExists: true });
    expect(cont().disabled).toBe(false);
    expect(screen.getAllByLabelText('Writable')).toHaveLength(5);
    expect(screen.getAllByText('/media/comics')).toHaveLength(2);
  });

  it('a missing library folder blocks Continue and says why', () => {
    const bad: FirstRunPaths = { ...writable, mediaRoot: { path: '/media', status: 'missing' } };
    stage({ adminExists: true, paths: bad });
    expect(cont().disabled).toBe(true);
    expect(reason()).toBe('The library folder needs to be writable');
    expect(screen.getAllByLabelText('Not writable')).toHaveLength(5);
  });

  it('an unwritable app data folder blocks Continue', () => {
    const bad: FirstRunPaths = {
      ...writable,
      configDir: { path: '/config', status: 'not-writable' },
    };
    stage({ adminExists: true, paths: bad });
    expect(cont().disabled).toBe(true);
    expect(reason()).toBe('The app data folder needs to be writable');
  });

  it('the library folder is read-only when BOOKKEEPRR_MEDIA_ROOT is set', () => {
    stage({ adminExists: true });
    expect(document.querySelector('#media-root')).toBeNull();
    expect(screen.getByText('Set by BOOKKEEPRR_MEDIA_ROOT.')).toBeTruthy();
  });

  it('an edited library folder must be checked, then is saved on Continue', async () => {
    respond = (url) =>
      url.startsWith('/api/first-run/check-paths')
        ? json({
            ...writable,
            mediaEnvSet: false,
            mediaRoot: { path: '/data', status: 'writable' },
          })
        : json({ status: 'writable' });
    stage({ adminExists: true, paths: { ...writable, mediaEnvSet: false } });
    fireEvent.change(document.querySelector('#media-root')!, { target: { value: '/data' } });
    expect(cont().disabled).toBe(true);
    expect(reason()).toBe('Check the library folder first');
    fireEvent.click(screen.getByRole('button', { name: /Check/ }));
    await waitFor(() => expect(cont().disabled).toBe(false));
    expect(calls[0]!.url).toBe('/api/first-run/check-paths?mediaRoot=%2Fdata');
    fireEvent.click(cont());
    expect(await screen.findByText('Connect a download client')).toBeTruthy();
    expect(calls[1]).toMatchObject({
      url: '/api/first-run/media-root',
      method: 'POST',
      body: { path: '/data' },
    });
  });

  it('a library folder that fails the check shows the problem', async () => {
    respond = () =>
      json({
        ...writable,
        mediaEnvSet: false,
        mediaRoot: { path: '/nope', status: 'not-writable' },
      });
    stage({ adminExists: true, paths: { ...writable, mediaEnvSet: false } });
    fireEvent.change(document.querySelector('#media-root')!, { target: { value: '/nope' } });
    fireEvent.click(screen.getByRole('button', { name: /Check/ }));
    expect(await screen.findByText(/can't write to \/nope/)).toBeTruthy();
    expect(reason()).toBe('The library folder needs to be writable');
  });
});

describe('first-run wizard: leaving Storage', () => {
  const editable: FirstRunPaths = { ...writable, mediaEnvSet: false };
  function respondChecked(path: string): void {
    respond = (url) =>
      url.startsWith('/api/first-run/check-paths')
        ? json({ ...editable, mediaRoot: { path, status: 'writable' } })
        : json({ status: 'writable' });
  }

  it('trims the library path before checking and saving', async () => {
    respondChecked('/data');
    stage({ adminExists: true, paths: editable });
    fireEvent.change(document.querySelector('#media-root')!, { target: { value: '  /data  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Check/ }));
    await waitFor(() => expect(cont().disabled).toBe(false));
    expect(calls[0]!.url).toBe('/api/first-run/check-paths?mediaRoot=%2Fdata');
    expect((document.querySelector('#media-root') as HTMLInputElement).value).toBe('/data');
    fireEvent.click(cont());
    await screen.findByText('Connect a download client');
    expect(calls[1]).toMatchObject({ url: '/api/first-run/media-root', body: { path: '/data' } });
  });

  it('saves a checked, edited library folder when leaving by Back', async () => {
    respondChecked('/data');
    stage({ adminExists: true, paths: editable, qbtInitial: qbtSaved });
    fireEvent.change(document.querySelector('#media-root')!, { target: { value: '/data' } });
    fireEvent.click(screen.getByRole('button', { name: /Check/ }));
    await waitFor(() => expect(cont().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/first-run/media-root' && c.method === 'POST')).toBe(
        true,
      ),
    );
    expect(calls.find((c) => c.url === '/api/first-run/media-root')!.body).toEqual({
      path: '/data',
    });
  });

  it('gates Launch on an unchecked library folder and says why', async () => {
    stage({ adminExists: true, paths: editable, qbtInitial: qbtSaved });
    fireEvent.click(cont()); // Storage -> Downloads (saves /media)
    await screen.findByText('Connect a download client');
    fireEvent.click(cont()); // -> Launch
    expect(screen.getByText('Ready to launch')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Library folder' }));
    fireEvent.change(document.querySelector('#media-root')!, { target: { value: '/elsewhere' } });
    // Leave Storage by the rail with the edit unchecked, then reach Launch.
    fireEvent.click(railStep('Downloads'));
    fireEvent.click(cont());
    expect(screen.getByText('Ready to launch')).toBeTruthy();
    const launchBtn = screen.getByRole('button', {
      name: /Launch bookkeeprr/,
    }) as HTMLButtonElement;
    expect(launchBtn.disabled).toBe(true);
    expect(reason()).toBe('Check the library folder first');
    expect(calls.some((c) => c.url === '/api/first-run/complete')).toBe(false);
  });
});

describe('first-run wizard: theming', () => {
  it('forces the dark stage tokens on the wizard root (readable in light mode)', () => {
    const { container } = stage();
    expect(container.querySelector('.dark-stage')).not.toBeNull();
  });

  it('uses dark ink, not white, on the solid ok pills', () => {
    stage({ adminExists: true });
    const pill = screen.getAllByText('Writable')[0]!.closest('span')!;
    expect(pill.className).toContain('text-[var(--color-status-foreground)]');
    expect(pill.className).not.toContain('text-white');
  });

  it('gives the phone progress buttons a 24px hit area', () => {
    stage({ adminExists: true });
    const btn = screen.getByRole('button', { name: 'Storage (current)' });
    expect(btn.className).toContain('h-6');
  });
});

describe('first-run wizard: launch and all set', () => {
  it('summarises, edits, launches, then shows the next steps', async () => {
    stage({ adminExists: true, adminName: 'alice@example.com', qbtInitial: qbtSaved });
    fireEvent.click(cont()); // Storage -> Downloads
    fireEvent.click(cont()); // Downloads -> Launch
    expect(screen.getByText('Ready to launch')).toBeTruthy();
    expect(screen.getByText('qbt:8080 - saved')).toBeTruthy();
    expect(screen.getByText('Not set up - optional')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Library folder' }));
    expect(screen.getByText('Where your files live')).toBeTruthy();
    // Launch was never finished, so it is locked in the rail: continue back to it.
    expect((railStep('Launch') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cont());
    fireEvent.click(cont());
    fireEvent.click(screen.getByRole('button', { name: /Launch bookkeeprr/ }));
    expect(await screen.findByText("You're all set, alice")).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/first-run/complete' && c.method === 'POST')).toBe(
      true,
    );
    for (const cta of ['Open Discover', 'Import from disk', 'Connect a phone', 'Metadata sources'])
      expect(screen.getByText(cta)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Go to the dashboard/ }).getAttribute('href')).toBe(
      '/',
    );
  });

  it('a failed launch shows an error and stays on Launch', async () => {
    respond = (url) => (url === '/api/first-run/complete' ? json({}, 500) : json({ ok: true }));
    stage({ adminExists: true, qbtInitial: qbtSaved });
    fireEvent.click(cont());
    fireEvent.click(cont());
    fireEvent.click(screen.getByRole('button', { name: /Launch bookkeeprr/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not finish setup/);
    expect(screen.getByText('Ready to launch')).toBeTruthy();
  });
});
