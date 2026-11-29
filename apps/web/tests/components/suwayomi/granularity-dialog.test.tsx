/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GranularityChoiceDialog } from '@/components/suwayomi/GranularityChoiceDialog';

function setup(ownedVolumeFiles: number) {
  const onChoose = vi.fn();
  const onCancel = vi.fn();
  render(
    <GranularityChoiceDialog
      open
      ownedVolumeFiles={ownedVolumeFiles}
      onChoose={onChoose}
      onCancel={onCancel}
    />,
  );
  return { onChoose, onCancel };
}

describe('GranularityChoiceDialog', () => {
  it('shows the explanation copy', () => {
    setup(0);
    expect(
      screen.getByText(
        "bookkeeprr can't tell which chapters belong to which volume for this series, so Suwayomi chapters can never be bundled. Switch it to chapters?",
      ),
    ).toBeTruthy();
  });

  it('with no owned volume files has no chapter input and passes plain choices', () => {
    const { onChoose } = setup(0);
    expect(screen.queryByLabelText('Your volumes cover up to which chapter?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chapters' }));
    expect(onChoose).toHaveBeenLastCalledWith({ switchToChapters: true });
    fireEvent.click(screen.getByRole('button', { name: 'Keep volumes' }));
    expect(onChoose).toHaveBeenLastCalledWith({ switchToChapters: false });
  });

  it('with owned volume files sends the entered chapter, or none when blank', () => {
    const { onChoose } = setup(3);
    const input = screen.getByLabelText('Your volumes cover up to which chapter?');
    fireEvent.change(input, { target: { value: '52' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chapters' }));
    expect(onChoose).toHaveBeenLastCalledWith({ switchToChapters: true, ownedThroughChapter: 52 });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to chapters' }));
    expect(onChoose).toHaveBeenLastCalledWith({ switchToChapters: true });
  });

  it('disables the button for negative or non-numeric input', () => {
    setup(3);
    const input = screen.getByLabelText('Your volumes cover up to which chapter?');
    const btn = screen.getByRole('button', { name: 'Switch to chapters' }) as HTMLButtonElement;
    for (const bad of ['-1', 'abc']) {
      fireEvent.change(input, { target: { value: bad } });
      expect(btn.disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: '0' } });
    expect(btn.disabled).toBe(false);
  });

  it('does not carry a typed chapter into the next prompt', () => {
    const onChoose = vi.fn();
    const ui = (open: boolean): React.JSX.Element => (
      <GranularityChoiceDialog
        open={open}
        ownedVolumeFiles={3}
        onChoose={onChoose}
        onCancel={vi.fn()}
      />
    );
    const { rerender } = render(ui(true));
    fireEvent.change(screen.getByLabelText('Your volumes cover up to which chapter?'), {
      target: { value: '52' },
    });
    rerender(ui(false));
    rerender(ui(true));
    expect(
      (screen.getByLabelText('Your volumes cover up to which chapter?') as HTMLInputElement).value,
    ).toBe('');
  });
});
