/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ActivityNavBadge } from '@/components/shell/ActivityNavBadge';

afterEach(cleanup);

function pill(label: string): { pill: HTMLElement; number: HTMLElement } {
  const srText = screen.getByText(label);
  expect(srText.className).toContain('sr-only');
  const pill = srText.parentElement!;
  const number = pill.querySelector<HTMLElement>('[aria-hidden]')!;
  return { pill, number };
}

describe('ActivityNavBadge', () => {
  it('shows the active count in the primary pill', () => {
    render(<ActivityNavBadge counts={{ active: 3, failed: 0, failedRecent: 0 }} />);
    const { pill: el, number } = pill('3 active downloads');
    expect(number.textContent).toBe('3');
    expect(el.className).toMatch(/bg-primary/);
  });

  it('shows recent failures in the destructive pill', () => {
    render(<ActivityNavBadge counts={{ active: 0, failed: 5, failedRecent: 2 }} />);
    const { pill: el, number } = pill('2 failed in the last day');
    expect(number.textContent).toBe('2');
    expect(el.className).toMatch(/bg-destructive/);
  });

  it('prefers recent failures over active downloads', () => {
    render(<ActivityNavBadge counts={{ active: 1, failed: 5, failedRecent: 2 }} />);
    const { pill: el, number } = pill('2 failed in the last day');
    expect(number.textContent).toBe('2');
    expect(el.className).toMatch(/bg-destructive/);
    expect(screen.queryByText('1 active downloads')).toBeNull();
  });

  it('renders nothing when only old failures exist', () => {
    const { container } = render(
      <ActivityNavBadge counts={{ active: 0, failed: 9, failedRecent: 0 }} />,
    );
    expect(container.innerHTML).toBe('');
  });
});
