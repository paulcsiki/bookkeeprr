/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationsSection } from '@/app/(app)/account/components/NotificationsSection';

const prefs = {
  pushGrabSuccess: true,
  pushImportSuccess: true,
  pushFailure: true,
  pushUpdateAvailable: true,
};

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async (_url: string, init?: RequestInit) => {
    const body = init?.method === 'PATCH' ? { ...prefs, ...JSON.parse(String(init.body)) } : prefs;
    return new Response(JSON.stringify({ prefs: body }), { status: 200 });
  }),
}));

import { apiFetch } from '@/lib/api-fetch';

describe('Account > Notifications', () => {
  it('shows the push toggles and saves a change', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NotificationsSection />
      </QueryClientProvider>,
    );
    const grab = await screen.findByRole('switch', { name: 'Release grabbed' });
    expect(grab.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(grab);
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/api/auth/me/notifications',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ pushGrabSuccess: false }),
        }),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: 'Release grabbed' }).getAttribute('aria-checked'),
      ).toBe('false'),
    );
  });
});
