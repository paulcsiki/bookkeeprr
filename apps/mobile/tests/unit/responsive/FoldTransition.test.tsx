import { useEffect } from 'react';
import { Animated, Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import {
  FOLD_MORPH_MS,
  FoldTransition,
  foldTransitionKey,
  useFoldMorphing,
} from '@/responsive/FoldTransition';

const mockLayout = { class: 'phone', twoPane: false };
jest.mock('@/responsive/useLayout', () => ({ useLayout: () => mockLayout }));
let mockReduce = false;
jest.mock('@/lib/useReduceMotion', () => ({ useReduceMotion: () => mockReduce }));

const mounts = { child: 0 };
function Child() {
  useEffect(() => {
    mounts.child += 1;
  }, []);
  const morphing = useFoldMorphing();
  return <Text testID="child">{morphing ? 'morphing' : 'settled'}</Text>;
}

const tree = () => (
  <FoldTransition>
    <Child />
  </FoldTransition>
);

const setLayout = (cls: string, twoPane: boolean) => {
  mockLayout.class = cls;
  mockLayout.twoPane = twoPane;
};

let timing: jest.SpyInstance;
beforeEach(() => {
  setLayout('phone', false);
  mockReduce = false;
  mounts.child = 0;
  timing = jest.spyOn(Animated, 'timing');
});
afterEach(() => timing.mockRestore());

describe('foldTransitionKey', () => {
  it('changes on a fold, ignores tablet rotation', () => {
    expect(foldTransitionKey({ class: 'phone', twoPane: false })).toBe('phone:false');
    expect(foldTransitionKey({ class: 'foldable-unfolded', twoPane: true })).toBe(
      'foldable-unfolded:true',
    );
    expect(foldTransitionKey({ class: 'tablet', twoPane: true })).toBe(
      foldTransitionKey({ class: 'tablet', twoPane: false }),
    );
  });
});

describe('FoldTransition', () => {
  it('does not animate on mount', async () => {
    await render(tree());
    expect(timing).not.toHaveBeenCalled();
    expect(screen.getByTestId('fold-transition')).toBeTruthy();
    expect(screen.getByTestId('child')).toHaveTextContent('settled');
  });

  it('settles over 460 ms when the class changes, without remounting the children', async () => {
    const view = await render(tree());
    setLayout('foldable-unfolded', true);
    await view.rerender(tree());
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing.mock.calls[0]?.[1]).toMatchObject({ toValue: 1, duration: FOLD_MORPH_MS });
    expect(FOLD_MORPH_MS).toBe(460);
    expect(screen.getByTestId('child')).toHaveTextContent('morphing');
    setLayout('phone', false);
    await view.rerender(tree());
    expect(timing).toHaveBeenCalledTimes(2);
    expect(mounts.child).toBe(1);
  });

  it('animates when the unfolded two-pane breakpoint is crossed', async () => {
    setLayout('foldable-unfolded', true);
    const view = await render(tree());
    setLayout('foldable-unfolded', false);
    await view.rerender(tree());
    expect(timing).toHaveBeenCalledTimes(1);
  });

  it('does not animate a tablet rotating through its two-pane breakpoint', async () => {
    setLayout('tablet', false);
    const view = await render(tree());
    setLayout('tablet', true);
    await view.rerender(tree());
    expect(timing).not.toHaveBeenCalled();
  });

  it('does not animate with reduced motion', async () => {
    mockReduce = true;
    const view = await render(tree());
    setLayout('foldable-unfolded', true);
    await view.rerender(tree());
    expect(timing).not.toHaveBeenCalled();
    expect(screen.getByTestId('child')).toHaveTextContent('settled');
  });

  it('is settled again once the animation has finished', async () => {
    const view = await render(tree());
    setLayout('foldable-unfolded', true);
    await view.rerender(tree());
    await act(async () => {
      await new Promise((r) => setTimeout(r, FOLD_MORPH_MS + 100));
    });
    expect(screen.getByTestId('child')).toHaveTextContent('settled');
  });
});
