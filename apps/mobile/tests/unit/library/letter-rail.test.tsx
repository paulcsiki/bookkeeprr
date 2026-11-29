// The iOS A-Z rail is taller than its letters (they sit centred in it), so a
// touch must be mapped against the letters' own laid-out frame.
import { render, screen, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { INDEX_LETTERS, LetterRail, letterAtOffset } from '@/features/library/LetterIndex';

const ROW = 13;
const COL_Y = 124;
const COL_H = INDEX_LETTERS.length * ROW;
const centreOf = (letter: string) => COL_Y + INDEX_LETTERS.indexOf(letter) * ROW + ROW / 2;

async function renderRail(present: string[]) {
  const onJump = jest.fn();
  await render(
    <ThemeProvider>
      <LetterRail
        letters={INDEX_LETTERS}
        present={new Set(present)}
        onJump={onJump}
        top={0}
        bottom={0}
      />
    </ThemeProvider>,
  );
  const rail = screen.getByTestId('library-letter-rail');
  await fireEvent(rail, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 20, height: 600 } },
  });
  await fireEvent(screen.getByTestId('library-letter-rail-letters'), 'layout', {
    nativeEvent: { layout: { x: 0, y: COL_Y, width: 20, height: COL_H } },
  });
  const touch = async (y: number) =>
    fireEvent(rail, 'responderGrant', { nativeEvent: { locationY: y } });
  return { onJump, touch };
}

describe('LetterRail', () => {
  it('jumps to the letter under the finger on a rail taller than its letters', async () => {
    const { onJump, touch } = await renderRail([...INDEX_LETTERS]);
    await touch(centreOf('B'));
    expect(onJump).toHaveBeenLastCalledWith('B');
    await touch(centreOf('T'));
    expect(onJump).toHaveBeenLastCalledWith('T');
  });

  it('a touch above or below the letters clamps to the first or last letter', async () => {
    const { onJump, touch } = await renderRail([...INDEX_LETTERS]);
    await touch(10);
    expect(onJump).toHaveBeenLastCalledWith('#');
    await touch(590);
    expect(onJump).toHaveBeenLastCalledWith('Z');
  });

  it('a dimmed letter snaps to the nearest present one', async () => {
    const { onJump, touch } = await renderRail(['B', 'T']);
    await touch(centreOf('C'));
    expect(onJump).toHaveBeenLastCalledWith('T');
    await touch(centreOf('Z'));
    expect(onJump).toHaveBeenLastCalledWith('T');
  });
});

describe('letterAtOffset', () => {
  it('maps an offset inside the letters frame', () => {
    const frame = { y: COL_Y, height: COL_H };
    expect(letterAtOffset(INDEX_LETTERS, centreOf('M'), frame)).toBe('M');
    expect(letterAtOffset(INDEX_LETTERS, 0, frame)).toBe('#');
    expect(letterAtOffset(INDEX_LETTERS, 10_000, frame)).toBe('Z');
  });
});
