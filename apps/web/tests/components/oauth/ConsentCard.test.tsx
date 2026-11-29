/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConsentCard, ORIGIN_MISMATCH_MESSAGE } from '@/app/oauth/authorize/ConsentCard';
import { redirectWithError, type AuthorizeQuery } from '@/lib/oauth-consent';
import { navigateTo } from '@/lib/oauth-navigate';

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(),
}));

// Wraps window.location.assign so navigation is observable in jsdom.
vi.mock('@/lib/oauth-navigate', () => ({
  navigateTo: vi.fn(),
}));

const QUERY: AuthorizeQuery = {
  clientId: 'cid_abc',
  redirectUri: 'http://127.0.0.1:33418/cb',
  responseType: 'code',
  codeChallenge: 'c'.repeat(43),
  codeChallengeMethod: 'S256',
  state: 'xyz',
  scope: null,
  resource: null,
};

function ok(overrides: Record<string, unknown> = {}): unknown {
  return {
    client: { name: 'Claude Code', redirectHost: '127.0.0.1:33418', clientUri: null },
    requestedAccess: 'full',
    user: { username: 'alice', role: 'admin' },
    durations: [7, 30, 90],
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type FetchMock = ReturnType<typeof vi.fn>;

async function fetchMock(): Promise<FetchMock> {
  const { apiFetch } = await import('@/lib/api-fetch');
  return apiFetch as unknown as FetchMock;
}

/** Route request vs decision; `decision` may be a function for pending control. */
async function setup(request: Response, decision?: () => Promise<Response>): Promise<FetchMock> {
  const m = await fetchMock();
  m.mockImplementation(async (url: string) => {
    if (url.startsWith('/api/oauth/authorize/request')) return request.clone();
    if (url === '/api/oauth/authorize/decision' && decision) return decision();
    throw new Error(`unexpected fetch ${url}`);
  });
  return m;
}

function decisionCalls(m: FetchMock): Array<Record<string, unknown>> {
  return m.mock.calls
    .filter((c) => c[0] === '/api/oauth/authorize/decision')
    .map((c) => JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>);
}

const assign = navigateTo as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  // Local noon, so the expected dates hold in every time zone.
  vi.setSystemTime(new Date(2026, 10, 14, 12));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ConsentCard', () => {
  it('shows a loading skeleton, then the client, user and role', async () => {
    const m = await setup(json(ok()));
    render(<ConsentCard query={QUERY} />);
    expect(screen.getByTestId('consent-loading')).toBeTruthy();
    expect(await screen.findByText('Claude Code')).toBeTruthy();
    expect(screen.getByText(/wants to act as you/)).toBeTruthy();
    expect(screen.getByText('alice')).toBeTruthy();
    expect(screen.getByText('admin')).toBeTruthy();
    expect(screen.getByText('127.0.0.1:33418')).toBeTruthy();
    expect(screen.getByText('Name not verified')).toBeTruthy();
    const url = m.mock.calls[0]![0] as string;
    const sp = new URLSearchParams(url.split('?')[1]);
    expect(sp.get('client_id')).toBe('cid_abc');
    expect(sp.get('redirect_uri')).toBe(QUERY.redirectUri);
  });

  it('defaults to 30 days with the expiry text, and switching to 7 updates the button', async () => {
    await setup(json(ok()));
    render(<ConsentCard query={QUERY} />);
    expect(await screen.findByRole('button', { name: 'Approve for 30 days' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '30 days' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByText('Mon, 14 Dec 2026')).toBeTruthy();
    expect(screen.getByText(/It can't be extended; the agent will ask again\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '7 days' }));
    expect(screen.getByRole('button', { name: 'Approve for 7 days' })).toBeTruthy();
    expect(screen.getByText('Sat, 21 Nov 2026')).toBeTruthy();
  });

  it('preselects Read-only when requestedAccess is read, and hides the warning', async () => {
    await setup(json(ok({ requestedAccess: 'read' })));
    render(<ConsentCard query={QUERY} />);
    const read = await screen.findByRole('radio', { name: /Read-only/ });
    expect(read.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('shows the admin warning note for Full access', async () => {
    await setup(json(ok()));
    render(<ConsentCard query={QUERY} />);
    const full = await screen.findByRole('radio', { name: /Full access/ });
    expect(full.getAttribute('aria-checked')).toBe('true');
    expect(full.textContent).toMatch(
      /Search, add and grab titles, manage downloads and change settings\. Anything you can do, including deleting\./,
    );
    expect(screen.getByRole('note').textContent).toBe(
      'Includes deleting series and files, and admin settings like users and sign-in. Only approve agents you trust.',
    );
  });

  it('leaves admin settings out of the warning for a regular user', async () => {
    await setup(json(ok({ user: { username: 'bob', role: 'user' } })));
    render(<ConsentCard query={QUERY} />);
    await screen.findByRole('radio', { name: /Full access/ });
    expect(screen.getByRole('note').textContent).toBe(
      'Includes deleting series and files. Only approve agents you trust.',
    );
  });

  it('moves duration and access with arrow keys (single tab stop)', async () => {
    await setup(json(ok()));
    render(<ConsentCard query={QUERY} />);
    await screen.findByRole('button', { name: 'Approve for 30 days' });
    const radios = (name: string): HTMLElement[] =>
      Array.from(
        screen.getByRole('radiogroup', { name }).querySelectorAll<HTMLElement>('[role=radio]'),
      );
    const [d7, d30, d90] = radios('Duration') as [HTMLElement, HTMLElement, HTMLElement];
    expect([d7.tabIndex, d30.tabIndex, d90.tabIndex]).toEqual([-1, 0, -1]);
    fireEvent.keyDown(d30, { key: 'ArrowRight' });
    expect(d90.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(d90);
    expect(screen.getByRole('button', { name: 'Approve for 90 days' })).toBeTruthy();
    fireEvent.keyDown(d90, { key: 'ArrowRight' });
    expect(d7.getAttribute('aria-checked')).toBe('true');

    const [full, read] = radios('Access') as [HTMLElement, HTMLElement];
    expect([full.tabIndex, read.tabIndex]).toEqual([0, -1]);
    fireEvent.keyDown(full, { key: 'ArrowDown' });
    expect(read.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(read);
    expect(screen.queryByRole('note')).toBeNull();
    fireEvent.keyDown(read, { key: 'ArrowUp' });
    expect(full.getAttribute('aria-checked')).toBe('true');
  });

  it('shows the fineprint as plain text (no link mid-flow)', async () => {
    await setup(json(ok()));
    render(<ConsentCard query={QUERY} />);
    expect(
      await screen.findByText('You can revoke access anytime in Account, AI agents.'),
    ).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('approves once (double click) and navigates to redirectTo', async () => {
    let resolve!: (r: Response) => void;
    const pending = new Promise<Response>((r) => {
      resolve = r;
    });
    const m = await setup(json(ok()), () => pending);
    render(<ConsentCard query={QUERY} />);
    const approve = await screen.findByRole('button', { name: 'Approve for 30 days' });
    fireEvent.click(approve);
    fireEvent.click(approve);
    await waitFor(() => expect(decisionCalls(m)).toHaveLength(1));
    expect((screen.getByRole('button', { name: /Approving/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Deny' }) as HTMLButtonElement).disabled).toBe(true);
    resolve(json({ redirectTo: 'http://127.0.0.1:33418/cb?code=abc&state=xyz' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('http://127.0.0.1:33418/cb?code=abc&state=xyz'),
    );
    expect(decisionCalls(m)).toHaveLength(1);
    expect(decisionCalls(m)[0]).toEqual({
      clientId: 'cid_abc',
      redirectUri: QUERY.redirectUri,
      responseType: 'code',
      codeChallenge: QUERY.codeChallenge,
      codeChallengeMethod: 'S256',
      state: 'xyz',
      scope: null,
      resource: null,
      decision: 'approve',
      days: 30,
      access: 'full',
    });
    const call = m.mock.calls.find((c) => c[0] === '/api/oauth/authorize/decision')!;
    expect((call[1] as RequestInit).method).toBe('POST');
    expect(await screen.findByRole('heading', { name: 'Claude Code is connected' })).toBeTruthy();
    expect(screen.getByText('Full access')).toBeTruthy();
    const manage = screen.getByRole('link', { name: /Manage AI agents/ });
    expect(manage.getAttribute('href')).toBe('/account/ai-agents');
    expect(manage.getAttribute('target')).toBe('_blank');
    expect(manage.getAttribute('rel')).toBe('noopener');
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'P' &&
          el.textContent === 'Return to Claude Code to continue. You can close this tab.',
      ),
    ).toBeTruthy();
  });

  it('shows a pending state on Deny only, leaving the Approve label alone', async () => {
    let resolve!: (r: Response) => void;
    const pending = new Promise<Response>((r) => {
      resolve = r;
    });
    await setup(json(ok()), () => pending);
    render(<ConsentCard query={QUERY} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));
    const deny = await screen.findByRole('button', { name: /Deny/ });
    await waitFor(() => expect(within(deny).getByRole('status')).toBeTruthy());
    expect((deny as HTMLButtonElement).disabled).toBe(true);
    const approve = screen.getByRole('button', {
      name: 'Approve for 30 days',
    }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(within(approve).queryByRole('status')).toBeNull();
    resolve(json({ redirectTo: 'http://127.0.0.1:33418/cb?error=access_denied&state=xyz' }));
    expect(await screen.findByText('Access denied')).toBeTruthy();
  });

  it('shows the Read-only badge with an eye on the done card', async () => {
    await setup(json(ok({ requestedAccess: 'read' })), async () =>
      json({ redirectTo: 'http://127.0.0.1:33418/cb?code=abc&state=xyz' }),
    );
    render(<ConsentCard query={QUERY} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve for 30 days' }));
    await screen.findByRole('heading', { name: 'Claude Code is connected' });
    const badge = screen.getByText('Read-only');
    expect(badge.querySelector('svg')).toBeTruthy();
  });

  it('denies with decision deny and shows Access denied', async () => {
    const m = await setup(json(ok()), async () =>
      json({ redirectTo: 'http://127.0.0.1:33418/cb?error=access_denied&state=xyz' }),
    );
    render(<ConsentCard query={QUERY} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'http://127.0.0.1:33418/cb?error=access_denied&state=xyz',
      ),
    );
    expect(decisionCalls(m)[0]!.decision).toBe('deny');
    expect(await screen.findByText('Access denied')).toBeTruthy();
  });

  it('shows a non-redirectable error card with no approve UI', async () => {
    await setup(
      json(
        {
          error: 'invalid_redirect_uri',
          description: 'invalid_redirect_uri',
          redirectable: false,
        },
        400,
      ),
    );
    render(<ConsentCard query={QUERY} />);
    expect(await screen.findByText('This sign-in link is not valid')).toBeTruthy();
    expect(screen.getByText('invalid_redirect_uri')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Back to bookkeeprr/ }).getAttribute('href')).toBe('/');
    expect(assign).not.toHaveBeenCalled();
  });

  it('shows a redirectable error with a Return to the agent button', async () => {
    await setup(
      json(
        {
          error: 'invalid_scope',
          description: 'Supported scopes are "read" and "write"',
          redirectable: true,
        },
        400,
      ),
    );
    render(<ConsentCard query={QUERY} />);
    expect(await screen.findByText('Supported scopes are "read" and "write"')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Return to the agent/ }));
    expect(assign).toHaveBeenCalledWith(redirectWithError(QUERY, 'invalid_scope'));
  });

  it('links to /change-password on 403 must_change_password', async () => {
    await setup(json({ error: 'must_change_password' }, 403));
    render(<ConsentCard query={QUERY} />);
    const link = await screen.findByRole('link', { name: /Change password/ });
    expect(link.getAttribute('href')).toBe('/change-password');
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
  });

  it('renders a long client name with markup as text, truncated, with a full title', async () => {
    const evil = `<b>bold</b>${'A'.repeat(289)}`;
    expect(evil.length).toBe(300);
    await setup(json(ok({ client: { name: evil, redirectHost: 'x', clientUri: null } })));
    const { container } = render(<ConsentCard query={QUERY} />);
    const name = await screen.findByTitle(evil);
    expect(name.textContent).toBe(evil);
    expect(name.className).toMatch(/truncate/);
    expect(container.querySelector('b')).toBeNull();
  });

  it.each([
    ['approve', 'Approve for 30 days', /is connected/],
    ['deny', 'Deny', /Access denied/],
  ] as const)(
    'truncates a long client name with a full title after %s',
    async (decision, button, heading) => {
      const evil = `<b>bold</b>${'A'.repeat(289)}`;
      await setup(
        json(ok({ client: { name: evil, redirectHost: 'x', clientUri: null } })),
        async () =>
          json({
            redirectTo: `http://127.0.0.1:33418/cb?${decision === 'deny' ? 'error=access_denied' : 'code=abc'}`,
          }),
      );
      const { container } = render(<ConsentCard query={QUERY} />);
      fireEvent.click(await screen.findByRole('button', { name: button }));
      expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
      const names = screen.getAllByTitle(evil);
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) {
        expect(n.textContent).toBe(evil);
        expect(n.className).toMatch(/truncate/);
      }
      // Every occurrence of the name on the card is a truncating, titled span.
      const card = container.querySelector('section')!;
      const occurrences = card.textContent!.split(evil).length - 1;
      expect(occurrences).toBe(names.length);
      expect(container.querySelector('b')).toBeNull();
    },
  );

  it('shows the full redirect URI for a custom scheme', async () => {
    await setup(
      json(ok({ client: { name: 'Cursor', redirectHost: 'anysphere', clientUri: null } })),
    );
    render(<ConsentCard query={{ ...QUERY, redirectUri: 'cursor://anysphere/cb' }} />);
    expect(await screen.findByText('cursor://anysphere/cb')).toBeTruthy();
  });

  it('explains an address mismatch on a decision 403 and re-enables the buttons', async () => {
    await setup(json(ok()), async () => json({ message: 'Forbidden' }, 403));
    render(<ConsentCard query={QUERY} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve for 30 days' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(ORIGIN_MISMATCH_MESSAGE);
    expect(ORIGIN_MISMATCH_MESSAGE).toMatch(/Settings, Authentication, Server address/);
    expect(screen.getByRole('alert').textContent).not.toMatch(/Forbidden/);
    const approve = screen.getByRole('button', {
      name: 'Approve for 30 days',
    }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Deny' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it('shows other decision failures as not saved', async () => {
    await setup(json(ok()), async () => json({ message: 'Server exploded' }, 500));
    render(<ConsentCard query={QUERY} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve for 30 days' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your decision was not saved: Server exploded',
    );
  });
});
