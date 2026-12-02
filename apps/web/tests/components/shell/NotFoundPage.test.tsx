/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NotFoundPage } from '@/components/shell/NotFoundPage';

const pathnameMock = vi.hoisted(() => vi.fn<() => string>(() => '/unknown-route'));
const backMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => pathnameMock(),
  useRouter: () => ({ back: backMock }),
}));

afterEach(() => {
  cleanup();
  pathnameMock.mockReset();
  pathnameMock.mockReturnValue('/unknown-route');
  backMock.mockReset();
});

describe('NotFoundPage', () => {
  it('renders route-not-found copy and Dashboard CTA for unknown paths', () => {
    pathnameMock.mockReturnValue('/some/bogus/path');
    render(<NotFoundPage />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
      'Nothing shelved at this address.',
    );
    expect(screen.getByTestId('not-found-path').textContent).toBe('/some/bogus/path');
    expect(screen.getByRole('link', { name: /Go to Dashboard/i }).getAttribute('href')).toBe(
      '/dashboard',
    );
  });

  it('renders missing-series context and Open Library CTA for /library/* paths', () => {
    pathnameMock.mockReturnValue('/library/9482');
    render(<NotFoundPage />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
      'This title is not on your shelf.',
    );
    expect(screen.getByTestId('not-found-path').textContent).toBe('/library/9482');
    expect(screen.getByRole('link', { name: /Open Library/i }).getAttribute('href')).toBe(
      '/library',
    );
  });

  it('renders missing-file context and Scan folders CTA for /read/* paths', () => {
    pathnameMock.mockReturnValue('/read/v/404');
    render(<NotFoundPage />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
      'That volume could not be opened.',
    );
    expect(screen.getByRole('link', { name: /Scan library folders/i }).getAttribute('href')).toBe(
      '/library/import',
    );
  });

  it('dispatches Cmd/Ctrl+K when Search library is clicked and calls router.back() on Go back', () => {
    const keySpy = vi.fn();
    window.addEventListener('keydown', keySpy);
    try {
      render(<NotFoundPage />);

      fireEvent.click(screen.getByRole('button', { name: /Search library/i }));
      expect(keySpy).toHaveBeenCalledTimes(1);
      const evt = keySpy.mock.calls[0]?.[0] as KeyboardEvent;
      expect(evt.key).toBe('k');
      expect(evt.metaKey).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: /Go back/i }));
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', keySpy);
    }
  });
});
