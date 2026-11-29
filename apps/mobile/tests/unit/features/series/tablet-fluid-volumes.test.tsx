import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { VolumesTab } from '@/features/series/VolumesTab';
import type { SeriesDetail, UnitState, Volume } from '@/api/schemas';
import type { AcquiredUnit } from '@/features/series/model';

jest.mock('@/components/Cover', () => ({ Cover: () => null }));

const s = {
  id: 1,
  title: 'Vinland Saga',
  contentType: 'manga',
  coverUrl: null,
  volumesList: [],
  totalChapters: 10,
} as unknown as SeriesDetail;

const vol = (id: number, extra: Partial<AcquiredUnit<Volume>> = {}): AcquiredUnit<Volume> => ({
  id,
  number: id,
  title: null,
  status: 'wanted',
  publishedAt: null,
  read: 'unread',
  ...extra,
});
const noop = () => undefined;

function tab(volumes: AcquiredUnit<Volume>[], fluid: boolean) {
  return (
    <ThemeProvider>
      <VolumesTab
        s={s}
        volumes={volumes}
        admin={false}
        serverUrl="http://x"
        loose={[]}
        fluid={fluid}
        onVolume={noop}
        onFind={noop}
        onFindAll={noop}
        onReadChapter={noop}
      />
    </ThemeProvider>
  );
}

const tileWidth = (id: number) =>
  StyleSheet.flatten(screen.getByTestId(`vol-${id}`).props.style).width;

describe('tablet volumes grid', () => {
  it('phone grid keeps its 30.5% tiles', async () => {
    await render(tab([vol(1), vol(2)], false));
    expect(tileWidth(1)).toBe('30.5%');
  });

  it('fluid grid sizes tiles in px from the measured pane (min 124, gap 16)', async () => {
    await render(tab([vol(1), vol(2), vol(3)], true));
    // Unmeasured: falls back to the percentage until the pane reports its width.
    expect(tileWidth(1)).toBe('30.5%');
    let grid = screen.getByTestId('vol-1').parent;
    while (grid && !grid.props.onLayout) grid = grid.parent;
    await act(async () => {
      grid!.props.onLayout?.({ nativeEvent: { layout: { width: 700, height: 400, x: 0, y: 0 } } });
    });
    // floor((700 + 16) / (124 + 16)) = 5 columns -> (700 - 4 * 16) / 5 = 127.
    expect(tileWidth(1)).toBe(127);
    await act(async () => {
      grid!.props.onLayout?.({ nativeEvent: { layout: { width: 380, height: 400, x: 0, y: 0 } } });
    });
    // 2 columns on a narrow pane -> (380 - 16) / 2 = 182.
    expect(tileWidth(1)).toBe(182);
  });

  it('renders every live acquisition state in the fluid grid too', async () => {
    const states: UnitState[] = [
      'missing',
      'searching',
      'queued',
      'downloading',
      'importing',
      'upcoming',
      'unmonitored',
    ];
    await render(
      tab(
        states.map((st, i) => vol(i + 1, { state: st, progress: 0.3 })),
        true,
      ),
    );
    states.forEach((_, i) => expect(screen.getByTestId(`unit-tile-${i + 1}`)).toBeTruthy());
    expect(screen.getByTestId('unit-bar-4')).toBeTruthy(); // downloading
    expect(screen.getByTestId('unit-indeterminate-5')).toBeTruthy(); // importing
    expect(screen.getByTestId('unit-bell-off-7')).toBeTruthy(); // unmonitored
  });
});
