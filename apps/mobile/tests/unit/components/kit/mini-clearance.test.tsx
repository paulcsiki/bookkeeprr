import { Text } from 'react-native';
import { PaneProvider, Screen, TabBarInsetProvider, useBottomClearance } from '@/components/kit';
import { renderKit } from './helpers';

// A tablet window: the mini player sits over the page and reserves 98 through
// the shell's TabBarInsetProvider.
const MINI = { overlay: 98 };

const padOf = (el: { props: { contentContainerStyle?: unknown } }) =>
  (el.props.contentContainerStyle as { paddingBottom: number }).paddingBottom;

function Probe({ base }: { base: number }) {
  return <Text testID="probe">{String(useBottomClearance(base))}</Text>;
}

describe('mini player clearance (one shared hook)', () => {
  it('useBottomClearance keeps its base without a mini player and clears it with one', async () => {
    const without = await renderKit(<Probe base={32} />);
    expect(without.getByTestId('probe').props.children).toBe('32');
    const withMini = await renderKit(
      <TabBarInsetProvider value={MINI}>
        <Probe base={32} />
      </TabBarInsetProvider>,
    );
    expect(withMini.getByTestId('probe').props.children).toBe(String(98 + 16));
  });

  it('a Settings pane page scrolls its last row clear of the mini player', async () => {
    const pane = { kind: 'pane', maxWidth: 680 } as const;
    const plain = await renderKit(
      <PaneProvider value={pane}>
        <Screen title="Naming" testID="pg">
          <Text>row</Text>
        </Screen>
      </PaneProvider>,
    );
    expect(padOf(plain.getByTestId('pg-scroll'))).toBe(64);
    const withMini = await renderKit(
      <TabBarInsetProvider value={MINI}>
        <PaneProvider value={pane}>
          <Screen title="Naming" testID="pg2">
            <Text>row</Text>
          </Screen>
        </PaneProvider>
      </TabBarInsetProvider>,
    );
    expect(padOf(withMini.getByTestId('pg2-scroll'))).toBeGreaterThanOrEqual(98);
  });
});
