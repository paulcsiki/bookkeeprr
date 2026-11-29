import { toast, useToasts } from '@/state/toastStore';

beforeEach(() => useToasts.setState({ toasts: [] }));

it('drops an identical consecutive plain toast', () => {
  toast({ message: 'Saved' });
  toast({ message: 'Saved' });
  expect(useToasts.getState().toasts).toHaveLength(1);
});

it('keeps a second same-message toast that carries its own action (each Undo is distinct)', () => {
  const undoA = jest.fn();
  const undoB = jest.fn();
  toast({ message: 'Removed 1 title', action: { label: 'Undo', onPress: undoA } });
  toast({ message: 'Removed 1 title', action: { label: 'Undo', onPress: undoB } });
  const toasts = useToasts.getState().toasts;
  expect(toasts).toHaveLength(2);
  toasts[1]!.action!.onPress();
  expect(undoB).toHaveBeenCalled();
});
