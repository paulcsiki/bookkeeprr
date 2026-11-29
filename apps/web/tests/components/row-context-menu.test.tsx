/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RowContextMenu } from '@/components/ui/row-context-menu';

afterEach(cleanup);

describe('RowContextMenu', () => {
  it('keeps the native menu inside editable fields', () => {
    render(
      <RowContextMenu items={[{ label: 'Rename', onSelect: vi.fn() }]} label="Actions for row">
        <div data-testid="row">
          <input aria-label="field" />
          <span>text</span>
        </div>
      </RowContextMenu>,
    );
    const ev = fireEvent.contextMenu(screen.getByLabelText('field'));
    expect(ev).toBe(true); // not default-prevented: the browser menu still shows
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.contextMenu(screen.getByText('text'));
    expect(screen.getByRole('menu', { name: 'Actions for row' })).toBeTruthy();
  });

  it('renders the row untouched when there are no items', () => {
    render(
      <RowContextMenu items={[]} label="Actions for row">
        <div data-testid="row">row</div>
      </RowContextMenu>,
    );
    const ev = fireEvent.contextMenu(screen.getByTestId('row'));
    expect(ev).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
