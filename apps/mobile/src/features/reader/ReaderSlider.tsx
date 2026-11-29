import { useMemo, useRef, useState, type ReactNode } from 'react';
import { View, PanResponder, type LayoutChangeEvent } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useReaderTheme } from './ReaderThemeContext';

/** Clamp a raw x offset within a track of `width` to a 0..1 position. */
export function posFromGesture(x: number, width: number): number {
  if (width <= 0) return 0;
  const p = x / width;
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

export interface ReaderSliderProps {
  /** 0..1. */
  value: number;
  /** Called with a 0..1 value while dragging (and on tap). */
  onChange?: ((v: number) => void) | undefined;
  /** Called once when the drag ends, with the final value. */
  onRelease?: ((v: number) => void) | undefined;
  /** Optional 0..1 tick marks (chapter starts) drawn across the track. */
  ticks?: number[] | undefined;
  accessibilityLabel: string;
  /** Spoken value, e.g. "Page 12 of 200". */
  accessibilityValueText?: string | undefined;
  /** Step used by the accessibility increment / decrement actions. */
  step?: number | undefined;
  testID?: string | undefined;
  thumbTestID?: string | undefined;
  /** Rendered above the thumb while dragging (the scrub preview bubble). */
  renderDragOverlay?: ((pos: number, width: number) => ReactNode) | undefined;
}

/**
 * The mock's styled range slider (`.rng`): a 4px track filled with the reader
 * accent up to the value, a 22px white thumb with a soft shadow, and optional
 * chapter ticks. A PanResponder maps the touch x to 0..1 against the measured
 * track width. Exposed to screen readers as an adjustable control.
 */
export function ReaderSlider({
  value,
  onChange,
  onRelease,
  ticks,
  accessibilityLabel,
  accessibilityValueText,
  step = 0.05,
  testID,
  thumbTestID,
  renderDragOverlay,
}: ReaderSliderProps) {
  const t = useTokens();
  const { palette } = useReaderTheme();
  const widthRef = useRef(0);
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState(value);
  const cbRef = useRef({ onChange, onRelease });
  cbRef.current = { onChange, onRelease };
  const lastRef = useRef(value);

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const p = posFromGesture(e.nativeEvent.locationX, widthRef.current);
          lastRef.current = p;
          setDragPos(p);
          setDragging(true);
          cbRef.current.onChange?.(p);
        },
        onPanResponderMove: (e) => {
          const p = posFromGesture(e.nativeEvent.locationX, widthRef.current);
          lastRef.current = p;
          setDragPos(p);
          cbRef.current.onChange?.(p);
        },
        onPanResponderRelease: () => {
          setDragging(false);
          cbRef.current.onRelease?.(lastRef.current);
        },
        onPanResponderTerminate: () => setDragging(false),
      }),
    [],
  );

  const shown = Math.max(0, Math.min(1, dragging ? dragPos : value));
  const adjust = (delta: number) => {
    const next = Math.max(0, Math.min(1, value + delta));
    onChange?.(next);
    onRelease?.(next);
  };

  return (
    <View
      testID={testID}
      onLayout={onLayout}
      {...responder.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={
        accessibilityValueText
          ? { text: accessibilityValueText }
          : { min: 0, max: 100, now: Math.round(shown * 100) }
      }
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => adjust(e.nativeEvent.actionName === 'increment' ? step : -step)}
      style={{ height: 28, justifyContent: 'center' }}
    >
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          height: 4,
          borderRadius: 4,
          backgroundColor: palette.line2,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 0,
          width: width * shown,
          height: 4,
          borderRadius: 4,
          backgroundColor: palette.accent,
        }}
      />
      {(ticks ?? []).map((tk, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: width * Math.max(0, Math.min(1, tk)),
            top: 10,
            width: 1,
            height: 8,
            backgroundColor: palette.inkSoft,
          }}
        />
      ))}
      <View
        testID={thumbTestID}
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: width * shown - 11,
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: t.switchThumb,
          shadowColor: t.scrim,
          shadowOpacity: 0.4,
          shadowRadius: 3,
          shadowOffset: { width: 0, height: 1 },
          elevation: 3,
          transform: [{ scale: dragging ? 1.12 : 1 }],
        }}
      />
      {dragging && renderDragOverlay ? renderDragOverlay(dragPos, width) : null}
    </View>
  );
}
