/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { MatcherForm, splitCategories } from '@/app/(app)/settings/matcher/MatcherForm';
import { AutoGrabForm } from '@/app/(app)/settings/auto-grab/AutoGrabForm';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const DEFAULTS = {
  groupTopWeight: 100,
  groupStepDown: 10,
  batchBonus: 30,
  seederMultiplier: 5,
  trustedBonus: 10,
  remakePenalty: -15,
  minSeeders: 1,
};
const initial = {
  weights: { ...DEFAULTS, seederMultiplier: 8 },
  adultFilter: { enabled: true, blockedCategories: ['4_1', '4_2'] },
};

function ok(config: unknown): Response {
  return new Response(JSON.stringify({ config }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  apiFetch.mockReset();
  vi.mocked(toast.success).mockReset();
});
afterEach(cleanup);

const saveButton = (): HTMLElement => screen.getByRole('button', { name: 'Save changes' });

describe('Settings > Release matching: MatcherForm', () => {
  it('shows no save bar until something changes', () => {
    render(<MatcherForm initial={initial} defaults={DEFAULTS} />);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('saves only the weights section when only a weight changed', async () => {
    const next = { ...initial.weights, seederMultiplier: 9 };
    apiFetch.mockResolvedValue(ok(next));
    render(<MatcherForm initial={initial} defaults={DEFAULTS} />);
    fireEvent.change(document.getElementById('mw-seeders')!, { target: { value: '9' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    const [url, init] = apiFetch.mock.calls[0]!;
    expect(url).toBe('/api/settings/matcher/weights');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual(next);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved weights settings'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
  });

  it('saves only the adult filter when only it changed', async () => {
    apiFetch.mockResolvedValue(ok({ enabled: false, blockedCategories: ['4_1', '4_2'] }));
    render(<MatcherForm initial={initial} defaults={DEFAULTS} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Skip adult releases' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    const [url, init] = apiFetch.mock.calls[0]!;
    expect(url).toBe('/api/settings/matcher/adult-filter');
    expect(JSON.parse(init.body)).toEqual({ enabled: false, blockedCategories: ['4_1', '4_2'] });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved adult filter settings'));
  });

  it('keeps the blocked categories visible and dimmed while the adult filter is off', () => {
    render(
      <MatcherForm
        initial={{ ...initial, adultFilter: { enabled: false, blockedCategories: ['4_1'] } }}
        defaults={DEFAULTS}
      />,
    );
    const field = screen.getByLabelText('Blocked categories') as HTMLInputElement;
    expect(screen.getByText('4_1')).toBeTruthy();
    expect(screen.getByText(/Used only while Skip adult releases is on/)).toBeTruthy();
    expect(field.closest('[data-dimmed="true"]')).toBeTruthy();
    // Still editable, so the list can be prepared before turning the filter on.
    expect(field.disabled).toBe(false);
  });

  it('Reset to defaults restores the server defaults as a draft', () => {
    render(<MatcherForm initial={initial} defaults={DEFAULTS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect((document.getElementById('mw-seeders') as HTMLInputElement).value).toBe('5');
    expect(saveButton()).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Reset to defaults' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('Discard drops the draft', () => {
    render(<MatcherForm initial={initial} defaults={DEFAULTS} />);
    fireEvent.change(document.getElementById('mw-seeders')!, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect((document.getElementById('mw-seeders') as HTMLInputElement).value).toBe('8');
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('splits pasted comma-separated categories into chips', () => {
    expect(splitCategories(['4_1', ' 4_2, 4_3 ,', '4_1'])).toEqual(['4_1', '4_2', '4_3']);
  });
});

describe('Settings > Release matching: AutoGrabForm', () => {
  it('saves the dry-run flag through the save bar', async () => {
    apiFetch.mockResolvedValue(ok({ dryRun: true, stallTimeoutMinutes: 30 }));
    render(<AutoGrabForm initial={{ dryRun: false, stallTimeoutMinutes: 30 }} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Dry run' }));
    expect(screen.getByText(/Dry run is on/)).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    const [url, init] = apiFetch.mock.calls[0]!;
    expect(url).toBe('/api/settings/auto-grab');
    expect(JSON.parse(init.body)).toEqual({ dryRun: true, stallTimeoutMinutes: 30 });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved auto-grab settings'));
  });

  it('saves the stalled download timeout', async () => {
    apiFetch.mockResolvedValue(ok({ dryRun: false, stallTimeoutMinutes: 45 }));
    render(<AutoGrabForm initial={{ dryRun: false, stallTimeoutMinutes: 30 }} />);
    const input = screen.getByLabelText('Stalled download timeout') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '45' } });
    fireEvent.blur(input);
    fireEvent.click(saveButton());
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse(apiFetch.mock.calls[0]![1].body)).toEqual({
      dryRun: false,
      stallTimeoutMinutes: 45,
    });
  });
});
