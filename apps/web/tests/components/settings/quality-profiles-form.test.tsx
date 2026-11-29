/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { apiFetch, refresh, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast }));

import {
  NewProfileButton,
  QualityProfilesForm,
  type ProfileView,
} from '@/app/(app)/settings/quality-profiles/QualityProfilesForm';

const profile = (over: Partial<ProfileView> = {}): ProfileView => ({
  id: 3,
  name: 'Digital',
  preferredGroups: ['LuCaZ'],
  preferredLanguages: ['en'],
  minSizeMb: null,
  maxSizeMb: null,
  preferCompleteBatches: false,
  isDefault: false,
  seriesCount: 2,
  ...over,
});

const ok = (body: unknown = {}) => new Response(JSON.stringify(body), { status: 200 });

describe('Settings > Quality profiles', () => {
  beforeEach(() => vi.clearAllMocks());

  it('refuses to save with both languages off', () => {
    render(<QualityProfilesForm profiles={[profile()]} />);
    fireEvent.click(screen.getByRole('switch', { name: 'English releases' }));
    expect(screen.getByText('Pick at least one language')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('saves edited fields through PATCH', async () => {
    apiFetch.mockResolvedValue(ok());
    render(<QualityProfilesForm profiles={[profile()]} />);
    fireEvent.change(screen.getByLabelText('Maximum size'), { target: { value: '800' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Prefer complete batches' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    const [url, init] = apiFetch.mock.calls[0]!;
    expect(url).toBe('/api/quality-profiles/3');
    expect(JSON.parse(init.body)).toEqual({
      name: 'Digital',
      preferredGroups: ['LuCaZ'],
      preferredLanguages: ['en'],
      minSizeMb: null,
      maxSizeMb: 800,
      preferCompleteBatches: true,
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('blocks a minimum above the maximum', () => {
    render(<QualityProfilesForm profiles={[profile({ maxSizeMb: 100 })]} />);
    fireEvent.change(screen.getByLabelText('Minimum size'), { target: { value: '500' } });
    expect(screen.getByText('The minimum size is above the maximum')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the server reason when a delete is refused', async () => {
    apiFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          message: 'Used by 2 series; move them to another profile first',
          seriesCount: 2,
        }),
        {
          status: 409,
        },
      ),
    );
    render(<QualityProfilesForm profiles={[profile()]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Digital' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Used by 2 series; move them to another profile first',
      ),
    );
  });

  it('marks the default and offers Make default on the others', () => {
    render(
      <QualityProfilesForm
        profiles={[profile({ id: 1, name: 'Default', isDefault: true }), profile()]}
      />,
    );
    expect(screen.getByText('Default', { selector: 'span *, span' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Make default' })).toHaveLength(1);
  });

  it('creates a new profile', async () => {
    apiFetch.mockResolvedValue(new Response(JSON.stringify({ id: 9 }), { status: 201 }));
    render(<NewProfileButton />);
    fireEvent.click(screen.getByRole('button', { name: /New profile/ }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/api/quality-profiles',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
