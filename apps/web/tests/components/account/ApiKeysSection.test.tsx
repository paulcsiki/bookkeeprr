/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ApiKeysSection } from '@/app/(app)/account/components/ApiKeysSection';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => mockFetch.mockReset());
afterEach(cleanup);

describe('ApiKeysSection', () => {
  it('shows an error with Try again when the key list fails to load', async () => {
    mockFetch.mockResolvedValueOnce(json({ message: 'Boom' }, 500));
    render(<ApiKeysSection />);
    expect(await screen.findByText('Could not load API keys.')).toBeTruthy();
    mockFetch.mockResolvedValueOnce(json({ keys: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No API keys yet')).toBeTruthy();
  });

  it('shows the one-time key in full, wrapping instead of cutting it off', async () => {
    const plaintext = `bkr_${'x'.repeat(64)}`;
    mockFetch.mockResolvedValueOnce(json({ keys: [] }));
    render(<ApiKeysSection />);
    await screen.findByText('No API keys yet');
    fireEvent.click(screen.getAllByRole('button', { name: /New key/ })[0]!);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Script' } });
    mockFetch.mockResolvedValueOnce(
      json({ id: 1, name: 'Script', keyPrefix: 'xxxx', plaintext }, 201),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }));
    const code = await screen.findByTestId('api-key-plaintext');
    expect(code.textContent).toBe(plaintext);
    expect(code.className).not.toContain('truncate');
    expect(code.className).toContain('break-all');
  });
});
