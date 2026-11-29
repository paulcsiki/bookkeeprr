import { useState } from 'react';
import { View, Text } from 'react-native';
import { text } from '@/theme/typography';
import { useReaderTheme } from './ReaderThemeContext';
import { ScrubBubble, type ScrubPreview } from './ScrubBubble';
import { ReaderSlider } from './ReaderSlider';

export { posFromGesture } from './ReaderSlider';

export interface ProgressRailProps {
  /** Current position, 0..1. */
  position: number;
  /** Left context label (e.g. `Page 12 of 200`). Facts, rendered mono. */
  leftLabel?: string | undefined;
  /** Right context label (e.g. `30% · 188 pages left`). */
  rightLabel?: string | undefined;
  /** Called with the 0..1 position the user lets go at. */
  onScrub?: ((pos: number) => void) | undefined;
  /** When provided, shows a ScrubBubble preview above the thumb while dragging. */
  scrubPreview?: ((pos: number) => ScrubPreview) | undefined;
  /** Chapter starts as 0..1 positions, drawn as ticks on the track. */
  ticks?: number[] | undefined;
  /** Spoken position, e.g. "Page 12 of 200". */
  accessibilityValueText?: string | undefined;
}

/**
 * The reader's position rail (mock `Rail`): the styled slider with chapter
 * ticks and two mono labels underneath. It sits inside the bottom chrome bar,
 * so it has no surface of its own. Scrubbing previews in a bubble and commits
 * on release, so a drag does not load every page it passes.
 */
export function ProgressRail({
  position,
  leftLabel,
  rightLabel,
  onScrub,
  scrubPreview,
  ticks,
  accessibilityValueText,
}: ProgressRailProps) {
  const { palette } = useReaderTheme();
  const [dragPos, setDragPos] = useState<number | null>(null);
  return (
    <View testID="reader-rail-wrap">
      <ReaderSlider
        testID="reader-rail"
        thumbTestID="reader-rail-thumb"
        value={dragPos ?? position}
        ticks={ticks}
        accessibilityLabel="Position"
        accessibilityValueText={accessibilityValueText ?? leftLabel}
        onChange={onScrub ? (p) => setDragPos(p) : undefined}
        onRelease={(p) => {
          setDragPos(null);
          onScrub?.(p);
        }}
        renderDragOverlay={
          scrubPreview
            ? (p, w) => <ScrubBubble preview={scrubPreview(p)} position={p} railWidth={w} />
            : undefined
        }
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <Text numberOfLines={1} style={[text.monoSm, { flexShrink: 1, color: palette.inkSoft }]}>
          {leftLabel ?? ''}
        </Text>
        <Text numberOfLines={1} style={[text.monoSm, { flexShrink: 1, color: palette.inkSoft }]}>
          {rightLabel ?? ''}
        </Text>
      </View>
    </View>
  );
}
