/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Trash2, Search } from 'lucide-react';
import { PortalMenu } from '@/components/series/PortalMenu';

afterEach(cleanup);

function setup(onSearch = vi.fn()) {
  const { container } = render(
    <div style={{ overflow: 'hidden' }} data-testid="clip">
      <PortalMenu
        label="More actions"
        items={[
          { icon: Search, label: 'Search releases', onSelect: onSearch },
          { icon: Trash2, label: 'Delete series', danger: true, sep: true },
        ]}
        renderTrigger={(p) => (
          <button type="button" aria-label="More" {...p}>
            ...
          </button>
        )}
      />
    </div>,
  );
  return { container, onSearch };
}

describe('PortalMenu', () => {
  it('renders the menu on document.body, outside the clipping ancestor', () => {
    const { container } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('menu', { name: 'More actions' });
    expect(container.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByRole('button', { name: 'More' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('runs the item and closes', () => {
    const { onSearch } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Search releases' }));
    expect(onSearch).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on Escape and on an outside click', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
