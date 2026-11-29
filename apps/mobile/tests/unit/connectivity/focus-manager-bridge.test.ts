import { AppState } from 'react-native';
import { focusManager } from '@tanstack/react-query';
import { wireFocusManager } from '@/state/focusManagerBridge';

afterEach(() => jest.restoreAllMocks());

it('mirrors AppState into TanStack focusManager so background polling pauses', () => {
  const listeners: ((s: string) => void)[] = [];
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
    listeners.push(cb as (s: string) => void);
    return { remove } as never;
  });
  const unwire = wireFocusManager();
  expect(listeners.length).toBeGreaterThan(0);
  listeners.forEach((l) => l('background'));
  expect(focusManager.isFocused()).toBe(false);
  listeners.forEach((l) => l('active'));
  expect(focusManager.isFocused()).toBe(true);
  unwire();
  expect(remove).toHaveBeenCalled();
});
