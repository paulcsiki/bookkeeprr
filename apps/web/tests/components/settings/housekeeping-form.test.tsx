/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HousekeepingForm } from '@/app/(app)/settings/housekeeping/HousekeepingForm';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/housekeeping',
}));

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('sonner', () => ({ toast }));

const INITIAL = {
  jobs: { terminalDays: 30, errorDays: 90 },
  backups: { daily: 14, monthlyDay1: 12 },
  visibility: { auditRetentionDays: 30, logRetentionDays: 7 },
  releases: { keepPerSeries: 30, olderThanDays: 90 },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('HousekeepingForm', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it('shows the save bar only after an edit, and Discard resets', () => {
    render(<HousekeepingForm initial={INITIAL} />);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Increase Daily backups to keep' }));
    expect((screen.getByLabelText('Daily backups to keep') as HTMLInputElement).value).toBe('15');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect((screen.getByLabelText('Daily backups to keep') as HTMLInputElement).value).toBe('14');
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('PATCHes only the changed sections, each to its own endpoint', async () => {
    apiFetch.mockImplementation(async (url: string, init: RequestInit) =>
      json({ config: JSON.parse(String(init.body)) }),
    );
    render(<HousekeepingForm initial={INITIAL} />);
    fireEvent.change(screen.getByLabelText('Best releases to keep per series'), {
      target: { value: '50' },
    });
    fireEvent.change(screen.getByLabelText('Failed tasks retention'), {
      target: { value: '60' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(apiFetch).toHaveBeenCalledWith(
      '/api/settings/housekeeping/jobs',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ terminalDays: 30, errorDays: 60 }),
      }),
    );
    expect(apiFetch).toHaveBeenCalledWith(
      '/api/settings/housekeeping/releases',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ keepPerSeries: 50, olderThanDays: 90 }),
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved releases retention'));
    expect(toast.success).toHaveBeenCalledWith('Saved jobs retention');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
  });

  it('keeps a failed section dirty and reports the error', async () => {
    apiFetch.mockResolvedValue(new Response('bad', { status: 422 }));
    render(<HousekeepingForm initial={INITIAL} />);
    fireEvent.change(screen.getByLabelText('Log file retention'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Save failed (422): bad'));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect((screen.getByLabelText('Log file retention') as HTMLInputElement).value).toBe('9');
  });

  it('Run now triggers the housekeeping job', async () => {
    apiFetch.mockResolvedValue(json({ ok: true, kind: 'housekeeping', ran: 1 }));
    render(<HousekeepingForm initial={INITIAL} />);
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Housekeeping started'));
    expect(apiFetch).toHaveBeenCalledWith(
      '/api/jobs/run',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'housekeeping' }) }),
    );
  });
});
