import type { ReactNode } from 'react';
import { View } from 'react-native';
import { FoldSplit } from '@/responsive/FoldSplit';
import { useLayout } from '@/responsive/useLayout';

/**
 * Two equal panes with a gap between them (the Activity queue split, the
 * Blocked and Tasks columns). On an unfolded foldable the panes are cut exactly
 * at the fold (the gap is centred on it, a hinge that hides screen widens it);
 * on a tablet they are two flexing columns. testIDs: `${testID}-left|right`.
 */
export function FoldPanes({
  left,
  right,
  gap,
  testID,
}: {
  left: ReactNode;
  right: ReactNode;
  gap: number;
  testID?: string;
}) {
  const { splitAtFold } = useLayout();
  if (splitAtFold) {
    return (
      <FoldSplit
        testID={testID}
        divider={false}
        leftFlex={1}
        rightFlex={1}
        leftStyle={{ paddingRight: gap / 2 }}
        rightStyle={{ paddingLeft: gap / 2 }}
        left={left}
        right={right}
      />
    );
  }
  const id = (s: string) => (testID ? `${testID}-${s}` : undefined);
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'flex-start', gap }}>
      <View testID={id('left')} style={{ flex: 1, minWidth: 0 }}>
        {left}
      </View>
      <View testID={id('right')} style={{ flex: 1, minWidth: 0 }}>
        {right}
      </View>
    </View>
  );
}
