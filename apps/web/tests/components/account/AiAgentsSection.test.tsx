/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AiAgentsSection } from '@/app/(app)/account/components/AiAgentsSection';
import { buildSetupSnippets } from '@/server/mcp/setup-snippets';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const MCP_URL = 'https://books.example/api/mcp';
const DAY = 86_400_000;

type Agent = {
  id: number;
  name: string;
  isManual: boolean;
  access: 'full' | 'read';
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};

function agentsFixture(): Agent[] {
  const now = Date.now();
  return [
    {
      id: 36,
      name: 'Claude Code',
      isManual: false,
      access: 'full',
      createdAt: new Date(now - 3 * DAY).toISOString(),
      expiresAt: new Date(now + 27 * DAY).toISOString(),
      lastUsedAt: new Date(now - 2 * 3_600_000).toISOString(),
    },
    {
      id: 37,
      name: 'homelab Hermes',
      isManual: true,
      access: 'read',
      createdAt: new Date(now - 29 * DAY).toISOString(),
      expiresAt: new Date(now + 1 * DAY).toISOString(),
      lastUsedAt: null,
    },
  ];
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type Routes = {
  agents?: () => Response;
  setupInfo?: () => Response;
  revoke?: () => Response;
  create?: () => Response;
};

function route(r: Routes = {}): void {
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url === '/api/mcp/setup-info' && method === 'GET') {
      return (
        r.setupInfo ?? (() => json({ mcpUrl: MCP_URL, clients: buildSetupSnippets(MCP_URL) }))
      )();
    }
    if (url === '/api/auth/me/agents' && method === 'GET') {
      return (r.agents ?? (() => json({ agents: agentsFixture() })))();
    }
    if (
      url.startsWith('/api/auth/me/agents/') &&
      method === 'DELETE' &&
      url !== '/api/auth/me/agents/manual-token'
    ) {
      return (r.revoke ?? (() => new Response(null, { status: 204 })))();
    }
    if (url === '/api/auth/me/agents/manual-token' && method === 'POST') {
      return (
        r.create ??
        (() =>
          json(
            {
              id: 99,
              token: 'bkm_secret_token_value',
              expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
            },
            201,
          ))
      )();
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  });
}

function calls(method: string, url: string): Array<RequestInit | undefined> {
  return apiFetch.mock.calls
    .filter((c) => c[0] === url && ((c[1] as RequestInit | undefined)?.method ?? 'GET') === method)
    .map((c) => c[1] as RequestInit | undefined);
}

function renderSection(role: 'admin' | 'user' = 'admin'): QueryClient {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AiAgentsSection role={role} />
    </QueryClientProvider>,
  );
  return qc;
}

const TOKEN = 'bkm_secret_token_value';

/** True if any mutation in the cache still holds the token anywhere in its state. */
function mutationCacheHasToken(qc: QueryClient): boolean {
  return qc
    .getMutationCache()
    .getAll()
    .some((m) => JSON.stringify(m.state).includes(TOKEN));
}

function removeClipboard(): void {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
}

const COPY_FAILED = 'Copy failed, select the text and copy it manually';

const writeText = vi.fn();

beforeEach(() => {
  apiFetch.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ConnectAgentPanel', () => {
  it('renders the MCP URL and the five client tabs', async () => {
    route();
    renderSection();
    const url = (await screen.findByLabelText('MCP server URL')) as HTMLInputElement;
    expect(url.value).toBe(MCP_URL);
    expect(url.readOnly).toBe(true);
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual([
      'Claude Code',
      'claude.ai',
      'Codex',
      'OpenClaw',
      'Hermes',
    ]);
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(`claude mcp add --transport http bookkeeprr ${MCP_URL}`)).toBeTruthy();
  });

  it('switches to Codex and shows its add command with a $ prompt', async () => {
    route();
    renderSection();
    fireEvent.click(await screen.findByRole('tab', { name: 'Codex' }));
    const cmd = screen.getByText(`codex mcp add bookkeeprr --url ${MCP_URL}`);
    expect(cmd.closest('code')!.textContent).toMatch(/^\$ codex mcp add/);
    expect(screen.getByRole('tab', { name: 'Codex' }).getAttribute('aria-selected')).toBe('true');
  });

  it('moves between tabs with the arrow keys', async () => {
    route();
    renderSection();
    const first = await screen.findByRole('tab', { name: 'Claude Code' });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = screen.getByRole('tab', { name: 'claude.ai' });
    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowLeft' });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Claude Code' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Hermes' }).getAttribute('aria-selected')).toBe('true');
  });

  it('disables headless mode for claude.ai with a note', async () => {
    route();
    renderSection();
    fireEvent.click(await screen.findByRole('tab', { name: 'claude.ai' }));
    const headless = screen.getByRole('radio', { name: /Headless token/ }) as HTMLButtonElement;
    expect(headless.disabled).toBe(true);
    const note = screen.getByText('claude.ai always signs in through the browser.');
    expect(note.id).not.toBe('');
    expect(headless.getAttribute('aria-describedby')).toBe(note.id);
    expect(
      screen.getByText('Open Settings, then Connectors, then Add custom connector.'),
    ).toBeTruthy();
  });

  it('moves the setup mode with arrow keys, skipping a disabled option', async () => {
    route();
    renderSection();
    const browser = await screen.findByRole('radio', { name: 'Sign in with browser' });
    const headless = screen.getByRole('radio', { name: /Headless token/ });
    expect(browser.tabIndex).toBe(0);
    expect(headless.tabIndex).toBe(-1);
    fireEvent.keyDown(browser, { key: 'ArrowRight' });
    expect(headless.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(headless);
    expect(headless.tabIndex).toBe(0);
    expect(browser.tabIndex).toBe(-1);
    fireEvent.keyDown(headless, { key: 'ArrowRight' });
    expect(browser.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: 'claude.ai' }));
    const only = screen.getByRole('radio', { name: 'Sign in with browser' });
    fireEvent.keyDown(only, { key: 'ArrowRight' });
    expect(only.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /Headless token/ }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('shows copy-failed feedback when the clipboard write throws synchronously', async () => {
    route();
    writeText.mockImplementation(() => {
      throw new Error('NotAllowedError');
    });
    renderSection();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Copy command' }))[0]!);
    expect(await screen.findByText(COPY_FAILED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
  });

  it('shows copy-failed feedback when the clipboard is unavailable', async () => {
    route();
    removeClipboard();
    renderSection();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Copy command' }))[0]!);
    expect(await screen.findByText(COPY_FAILED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
  });

  it('shows headless steps and a notice that opens the create-token dialog', async () => {
    route();
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: /Headless token/ }));
    expect(screen.getByText(/--header "Authorization: Bearer <token>"/)).toBeTruthy();
    const notice = screen.getByRole('note');
    fireEvent.click(within(notice).getByRole('button', { name: 'Create a token' }));
    expect(await screen.findByRole('dialog', { name: 'Create a token' })).toBeTruthy();
  });

  it('copies the URL and shows Copied', async () => {
    route();
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(MCP_URL);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('copies a command step', async () => {
    route();
    renderSection();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Copy command' }))[0]!);
    expect(writeText).toHaveBeenCalledWith(`claude mcp add --transport http bookkeeprr ${MCP_URL}`);
  });

  it('shows an error with Retry when setup info fails', async () => {
    let fail = true;
    route({
      setupInfo: () =>
        fail
          ? json({ message: 'boom' }, 500)
          : json({ mcpUrl: MCP_URL, clients: buildSetupSnippets(MCP_URL) }),
    });
    renderSection();
    const panel = await screen.findByRole('region', { name: 'Connect an agent' });
    expect(await within(panel).findByText(/Could not load setup instructions/)).toBeTruthy();
    fail = false;
    fireEvent.click(within(panel).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText('MCP server URL')).toBeTruthy();
  });
});

describe('ConnectedAgentsList', () => {
  it('renders access, Manual, Soon and Never', async () => {
    route();
    renderSection();
    const list = await screen.findByRole('table', { name: 'Connected agents' });
    const rows = await within(list).findAllByRole('row');
    // header + 2 agents
    expect(rows).toHaveLength(3);
    const claude = rows[1]!;
    const hermes = rows[2]!;
    expect(within(claude).getByText('Claude Code')).toBeTruthy();
    expect(within(claude).getByText('Full access')).toBeTruthy();
    expect(within(claude).getByText(/^connected/)).toBeTruthy();
    expect(within(claude).queryByText('Manual')).toBeNull();
    expect(within(claude).queryByText('Soon')).toBeNull();
    expect(within(hermes).getByText('Read-only').querySelector('svg')).toBeTruthy();
    expect(within(hermes).getByText(/^created/)).toBeTruthy();
    expect(within(hermes).getByText('Manual')).toBeTruthy();
    expect(within(hermes).getByText('Soon')).toBeTruthy();
    expect(within(hermes).getByText('Never')).toBeTruthy();
    expect(within(hermes).getByText('homelab Hermes').getAttribute('title')).toBe('homelab Hermes');
  });

  it('shows no Soon badge on a fresh 7-day grant', async () => {
    const now = Date.now();
    route({
      agents: () =>
        json({
          agents: [
            {
              id: 50,
              name: 'Codex',
              isManual: false,
              access: 'read',
              createdAt: new Date(now).toISOString(),
              expiresAt: new Date(now + 7 * DAY).toISOString(),
              lastUsedAt: null,
            },
          ],
        }),
    });
    renderSection();
    const list = await screen.findByRole('table', { name: 'Connected agents' });
    expect(within(list).getByText('Codex')).toBeTruthy();
    expect(within(list).queryByText('Soon')).toBeNull();
  });

  it('formats the exact-time tooltips like the consent page (en-GB)', async () => {
    const at = new Date(2026, 11, 14, 9, 5);
    route({
      agents: () =>
        json({
          agents: [
            {
              id: 51,
              name: 'Codex',
              isManual: false,
              access: 'read',
              createdAt: at.toISOString(),
              expiresAt: at.toISOString(),
              lastUsedAt: at.toISOString(),
            },
          ],
        }),
    });
    renderSection();
    const list = await screen.findByRole('table', { name: 'Connected agents' });
    await waitFor(() => {
      const times = list.querySelectorAll('time');
      expect(times).toHaveLength(3);
      for (const t of times) expect(t.getAttribute('title')).toBe('Mon, 14 Dec 2026, 09:05');
    });
  });

  it('revokes after confirmation, DELETEs and refetches', async () => {
    route();
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Claude Code' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Revoke Claude Code?')).toBeTruthy();
    expect(
      within(dialog).getByText(
        "It stops working on its next request. To use it again you'll have to approve it again.",
      ),
    ).toBeTruthy();
    const before = calls('GET', '/api/auth/me/agents').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(calls('DELETE', '/api/auth/me/agents/36')).toHaveLength(1));
    await waitFor(() => expect(calls('GET', '/api/auth/me/agents').length).toBeGreaterThan(before));
    expect(toast.success).toHaveBeenCalledWith('Agent revoked');
  });

  it('shows the empty state', async () => {
    route({ agents: () => json({ agents: [] }) });
    renderSection();
    expect(await screen.findByText('No agents connected')).toBeTruthy();
  });

  it('shows an error with Retry', async () => {
    let fail = true;
    route({
      agents: () => (fail ? json({ message: 'boom' }, 500) : json({ agents: agentsFixture() })),
    });
    renderSection();
    expect(await screen.findByText(/Could not load your agents/)).toBeTruthy();
    fail = false;
    const section = screen.getByRole('region', { name: 'Connected agents' });
    fireEvent.click(within(section).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'Connected agents' })).toBeTruthy();
  });
});

describe('CreateAgentTokenDialog', () => {
  async function openDialog(): Promise<HTMLElement> {
    const section = await screen.findByRole('region', { name: 'Connected agents' });
    fireEvent.click(within(section).getByRole('button', { name: 'Create a token' }));
    return screen.findByRole('dialog', { name: 'Create a token' });
  }

  it('blocks an empty name with the inline error', async () => {
    route();
    renderSection();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
    expect(
      await within(dialog).findByText('Give the token a name so you can recognise it later.'),
    ).toBeTruthy();
    expect(calls('POST', '/api/auth/me/agents/manual-token')).toHaveLength(0);
  });

  it('creates a token, shows it once, and clears it on close', async () => {
    route();
    const qc = renderSection();
    let dialog = await openDialog();
    expect(
      within(dialog).getByRole('radio', { name: '30 days' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(dialog)
        .getByRole('radio', { name: /Read-only/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: '  homelab Hermes ' },
    });
    const before = calls('GET', '/api/auth/me/agents').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

    expect(await screen.findByText('Copy your token now')).toBeTruthy();
    const posts = calls('POST', '/api/auth/me/agents/manual-token');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]!.body as string)).toEqual({
      name: 'homelab Hermes',
      days: 30,
      access: 'read',
    });
    expect(screen.getByText('bkm_secret_token_value')).toBeTruthy();
    expect(
      screen.getByText(
        "Anyone with this token can act as you. Store it in your agent's config, not in chat.",
      ),
    ).toBeTruthy();
    await waitFor(() => expect(calls('GET', '/api/auth/me/agents').length).toBeGreaterThan(before));

    fireEvent.click(screen.getByRole('button', { name: 'Copy token' }));
    expect(writeText).toHaveBeenCalledWith('bkm_secret_token_value');

    expect(mutationCacheHasToken(qc)).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('bkm_secret_token_value')).toBeNull();
    await waitFor(() => expect(mutationCacheHasToken(qc)).toBe(false));

    dialog = await openDialog();
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('bkm_secret_token_value')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Create token' })).toBeTruthy();
  });

  async function createToken(): Promise<void> {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'ci' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
    expect(await screen.findByText(TOKEN)).toBeTruthy();
  }

  it.each([
    ['Escape', (d: HTMLElement) => fireEvent.keyDown(d, { key: 'Escape' })],
    [
      'the X button',
      (d: HTMLElement) => fireEvent.click(within(d).getByRole('button', { name: 'Close' })),
    ],
  ] as const)('clears the token when closed with %s', async (_, close) => {
    route();
    const qc = renderSection();
    await createToken();
    close(screen.getByRole('dialog'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(TOKEN)).toBeNull();
    await waitFor(() => expect(mutationCacheHasToken(qc)).toBe(false));
    const dialog = await openDialog();
    expect(within(dialog).getByRole('button', { name: 'Create token' })).toBeTruthy();
    expect(screen.queryByText(TOKEN)).toBeNull();
  });

  it('keeps the token on an outside click; Escape still closes it', async () => {
    route();
    renderSection();
    await createToken();
    const overlay = document.querySelector('[data-state="open"][class*="fixed inset-0"]');
    expect(overlay).toBeTruthy();
    fireEvent.pointerDown(overlay!);
    fireEvent.pointerUp(overlay!);
    fireEvent.click(overlay!);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(TOKEN)).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('stays open while create is pending, then shows the token', async () => {
    let resolve!: (r: Response) => void;
    const pending = new Promise<Response>((r) => {
      resolve = r;
    });
    route({ create: () => pending as unknown as Response });
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'ci' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
    await within(dialog).findByRole('button', { name: /Creating/ });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole('dialog')).toBeTruthy();
    resolve(
      json({ id: 99, token: TOKEN, expiresAt: new Date(Date.now() + 30 * DAY).toISOString() }, 201),
    );
    expect(await screen.findByText(TOKEN)).toBeTruthy();
  });

  it('describes Full access like the consent page and warns while it is selected', async () => {
    route();
    renderSection('user');
    const dialog = await openDialog();
    expect(within(dialog).queryByRole('note')).toBeNull();
    const full = within(dialog).getByRole('radio', { name: /Full access/ });
    expect(full.textContent).toMatch(/Anything you can do, including deleting\./);
    fireEvent.click(full);
    expect(within(dialog).getByRole('note').textContent).toBe(
      'Includes deleting series and files. Only approve agents you trust.',
    );
  });

  it('shows copy-failed feedback when the token copy is rejected', async () => {
    route();
    writeText.mockRejectedValue(new Error('denied'));
    renderSection();
    await createToken();
    fireEvent.click(screen.getByRole('button', { name: 'Copy token' }));
    expect(await screen.findByText(COPY_FAILED)).toBeTruthy();
  });

  it('moves duration and access with arrow keys (single tab stop)', async () => {
    route();
    renderSection();
    const dialog = await openDialog();
    const radios = (name: string): HTMLElement[] =>
      within(within(dialog).getByRole('radiogroup', { name })).getAllByRole('radio');
    const [d7, d30, d90] = radios('Duration') as [HTMLElement, HTMLElement, HTMLElement];
    expect([d7.tabIndex, d30.tabIndex, d90.tabIndex]).toEqual([-1, 0, -1]);
    fireEvent.keyDown(d30, { key: 'ArrowRight' });
    expect(d90.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(d90);
    fireEvent.keyDown(d90, { key: 'ArrowRight' });
    expect(d7.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(d7, { key: 'ArrowLeft' });
    expect(d90.getAttribute('aria-checked')).toBe('true');

    const [read, full] = radios('Access') as [HTMLElement, HTMLElement];
    expect([read.tabIndex, full.tabIndex]).toEqual([0, -1]);
    fireEvent.keyDown(read, { key: 'ArrowDown' });
    expect(full.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(full);
    expect([read.tabIndex, full.tabIndex]).toEqual([-1, 0]);
    fireEvent.keyDown(full, { key: 'ArrowUp' });
    expect(read.getAttribute('aria-checked')).toBe('true');

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'ci' } });
    fireEvent.keyDown(read, { key: 'ArrowDown' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
    await screen.findByText('Copy your token now');
    expect(
      JSON.parse(calls('POST', '/api/auth/me/agents/manual-token')[0]!.body as string),
    ).toEqual({ name: 'ci', days: 90, access: 'full' });
  });

  it('sends the chosen duration and access', async () => {
    route();
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'ci' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: '90 days' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: /Full access/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
    await screen.findByText('Copy your token now');
    expect(
      JSON.parse(calls('POST', '/api/auth/me/agents/manual-token')[0]!.body as string),
    ).toEqual({ name: 'ci', days: 90, access: 'full' });
  });

  it('shows a server error inline and keeps the form', async () => {
    route({ create: () => json({ message: 'Invalid body' }, 422) });
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'ci' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(within(dialog).getByRole('alert').textContent).toMatch(/Invalid body/);
    expect(within(dialog).getByRole('button', { name: 'Create token' })).toBeTruthy();
  });
});
