/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DeleteAccountDialog } from '@/app/(app)/account/components/DeleteAccountDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DeleteAccountDialog', () => {
  it('a wrong password shows an inline error and does not leave the page', async () => {
    // The real apiFetch: a 401 here would send the browser to /login.
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: 'Current password incorrect' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const before = window.location.href;
    render(<DeleteAccountDialog open onOpenChange={() => {}} />);
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByText("That's not your current password.")).toBeTruthy();
    expect(window.location.href).toBe(before);
  });
});
