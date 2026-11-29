/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationsForm } from '@/app/(app)/settings/notifications/NotificationsForm';

const apiFetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: (url: string, init?: RequestInit) => apiFetch(url, init),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const SETTINGS = {
  discordWebhookUrl: '••••••••',
  discordWebhookConfigured: true,
  discordUsername: 'bookkeeprr',
  discordAvatarUrl: null,
  appriseUrl: null,
  appriseConfigured: false,
  eventGrabSuccess: true,
  eventImportSuccess: true,
  eventFailure: true,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(testResult: unknown = { discord: 'ok', apprise: 'not-configured' }) {
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/settings/notifications' && !init?.method) return json(SETTINGS);
    if (url === '/api/settings/notifications/test') return json(testResult);
    return json({ ok: true });
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NotificationsForm />
    </QueryClientProvider>,
  );
}

function patchBody(): unknown {
  const call = apiFetch.mock.calls.find(
    ([url, init]) => url === '/api/settings/notifications' && init?.method === 'PATCH',
  );
  return call ? JSON.parse(call[1]!.body as string) : undefined;
}

describe('NotificationsForm', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it('never echoes the stored webhook and keeps it when saving other fields', async () => {
    setup();
    await screen.findByText('Saved on the server');
    expect(screen.queryByDisplayValue('••••••••')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Import success' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
    expect(patchBody()).toEqual({
      discordWebhookUrl: '',
      discordUsername: 'bookkeeprr',
      discordAvatarUrl: null,
      appriseUrl: '',
      eventGrabSuccess: true,
      eventImportSuccess: false,
      eventFailure: true,
    });
  });

  it('sends null to remove a stored webhook', async () => {
    setup();
    await screen.findByText('Saved on the server');
    fireEvent.click(screen.getByRole('button', { name: 'Remove stored value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(patchBody()).toMatchObject({ discordWebhookUrl: null, appriseUrl: '' });
  });

  it('sends a typed Apprise URL', async () => {
    setup();
    await screen.findByText('Saved on the server');
    fireEvent.change(screen.getByLabelText('Apprise URL'), {
      target: { value: 'http://apprise:8000/notify/x' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(patchBody()).toMatchObject({ appriseUrl: 'http://apprise:8000/notify/x' });
  });

  it('reports the test result per channel', async () => {
    setup({ discord: { error: 'Webhook returned 404' }, apprise: 'not-configured' });
    await screen.findByText('Saved on the server');
    fireEvent.click(screen.getByRole('button', { name: 'Send test message' }));
    await waitFor(() =>
      expect(screen.getAllByText(/Webhook returned 404/).length).toBeGreaterThan(0),
    );
    expect(apiFetch.mock.calls.some(([url]) => url === '/api/settings/notifications/test')).toBe(
      true,
    );
  });
});
