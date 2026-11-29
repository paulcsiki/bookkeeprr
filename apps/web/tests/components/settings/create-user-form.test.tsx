/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateUserForm } from '@/app/(app)/settings/users/CreateUserForm';

const push = vi.fn();
const refresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
}));

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response('{}', { status: 200 })),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

describe('CreateUserForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders the add-user header and an Add user button', () => {
    render(<CreateUserForm />);
    expect(screen.getByRole('heading', { name: 'Add user' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add user' })).toBeTruthy();
  });

  it('submits POST /api/users with the entered fields and navigates back', async () => {
    const { apiFetch } = await import('@/lib/api-fetch');
    const { container } = render(<CreateUserForm />);

    fireEvent.change(container.querySelector('#create-email')!, {
      target: { value: 'alice@example.org' },
    });
    fireEvent.change(container.querySelector('#create-password')!, {
      target: { value: 'hunter2hunter2' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/api/users',
        expect.objectContaining({ method: 'POST' }),
      ),
    );

    const call = (apiFetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => c[0] === '/api/users',
    );
    expect(call).toBeTruthy();
    const body = JSON.parse((call![1] as RequestInit).body as string) as {
      username: string;
      password: string;
      role: string;
      mustChangePassword: boolean;
    };
    expect(body.username).toBe('alice@example.org');
    expect(body.password).toBe('hunter2hunter2');
    expect(body.role).toBe('user');
    expect(body.mustChangePassword).toBe(true);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/settings/users'));
    // The destination is force-dynamic, so the push itself re-fetches the
    // fresh user list — no redundant router.refresh() should be issued.
    expect(refresh).not.toHaveBeenCalled();
  });

  it('sends an optional display name, trimmed, and leaves it out when blank', async () => {
    const { apiFetch } = await import('@/lib/api-fetch');
    const mock = apiFetch as unknown as ReturnType<typeof vi.fn>;
    const { container } = render(<CreateUserForm />);
    const name = container.querySelector<HTMLInputElement>('#create-display-name')!;
    expect(name).toBeTruthy();
    expect(name.required).toBe(false);
    expect(name.maxLength).toBe(80);
    fireEvent.change(container.querySelector('#create-email')!, {
      target: { value: 'alice@example.org' },
    });
    fireEvent.change(container.querySelector('#create-password')!, {
      target: { value: 'hunter2hunter2' },
    });
    fireEvent.change(name, { target: { value: '  Alice Liddell  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));
    await waitFor(() => expect(mock).toHaveBeenCalled());
    const sent = JSON.parse((mock.mock.calls[0]![1] as RequestInit).body as string) as {
      displayName?: string;
    };
    expect(sent.displayName).toBe('Alice Liddell');

    mock.mockClear();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add user' })).toBeTruthy());
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));
    await waitFor(() => expect(mock).toHaveBeenCalled());
    const blank = JSON.parse((mock.mock.calls[0]![1] as RequestInit).body as string) as object;
    expect(blank).not.toHaveProperty('displayName');
  });

  it('surfaces a server error and does not navigate', async () => {
    const { apiFetch } = await import('@/lib/api-fetch');
    const { toast } = await import('sonner');
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Email taken' }), { status: 409 }),
    );

    const { container } = render(<CreateUserForm />);
    fireEvent.change(container.querySelector('#create-email')!, {
      target: { value: 'bob@example.org' },
    });
    fireEvent.change(container.querySelector('#create-password')!, {
      target: { value: 'hunter2hunter2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Email taken'));
    expect(push).not.toHaveBeenCalled();
  });

  it('a non-JSON error page shows a readable toast, not a parse error', async () => {
    const { apiFetch } = await import('@/lib/api-fetch');
    const { toast } = await import('sonner');
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response('<html>Bad gateway</html>', { status: 502 }),
    );
    const { container } = render(<CreateUserForm />);
    fireEvent.change(container.querySelector('#create-email')!, {
      target: { value: 'bob@example.org' },
    });
    fireEvent.change(container.querySelector('#create-password')!, {
      target: { value: 'hunter2hunter2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Could not add the user (HTTP 502)'),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it('asks for an email address and refuses one that is not an email', async () => {
    const { apiFetch } = await import('@/lib/api-fetch');
    const { toast } = await import('sonner');
    const { container } = render(<CreateUserForm />);
    const email = container.querySelector<HTMLInputElement>('#create-email')!;
    expect(email.type).toBe('email');
    expect(screen.getByText('Email')).toBeTruthy();
    expect(screen.queryByText('Username')).toBeNull();
    fireEvent.change(email, { target: { value: 'alice' } });
    fireEvent.change(container.querySelector('#create-password')!, {
      target: { value: 'hunter2hunter2' },
    });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Enter a valid email address.'));
    expect(apiFetch).not.toHaveBeenCalled();
    expect(email.maxLength).toBe(64);
  });
});
