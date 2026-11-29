import { View, Pressable } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useKitPlatform } from './kit/platform';

interface Props {
  on: boolean;
  onChange: (next: boolean) => void;
  testID?: string | undefined;
  /** Spoken name of the setting (the mock requires one on every switch). */
  accessibilityLabel?: string | undefined;
  disabled?: boolean | undefined;
}

// 51x31 switch (mock `Toggle`, iOS proportions on both platforms): primary
// track when on, `elevated2` when off, white thumb.
// Android renders the Material 3 switch instead: 52x32 track, outlined when
// off with a small muted thumb, primary when on with a larger primaryFg thumb.
export function Toggle({ on, onChange, testID, accessibilityLabel, disabled }: Props) {
  const t = useTokens();
  const m3 = useKitPlatform() === 'android';
  return (
    <Pressable
      testID={testID}
      onPress={() => onChange(!on)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: on, disabled: !!disabled }}
      hitSlop={6}
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      {m3 ? (
        <View
          style={{
            width: 52,
            height: 32,
            borderRadius: 16,
            borderWidth: 2,
            borderColor: on ? t.primary : t.textMuted,
            backgroundColor: on ? t.primary : t.elevated2,
            justifyContent: 'center',
            paddingHorizontal: on ? 2 : 6,
          }}
        >
          <View
            testID={testID ? `${testID}-thumb` : undefined}
            style={{
              alignSelf: on ? 'flex-end' : 'flex-start',
              width: on ? 24 : 16,
              height: on ? 24 : 16,
              borderRadius: 12,
              backgroundColor: on ? t.primaryFg : t.textMuted,
            }}
          />
        </View>
      ) : (
        <View
          style={{
            width: 51,
            height: 31,
            borderRadius: 999,
            backgroundColor: on ? t.primary : t.elevated2,
            justifyContent: 'center',
            paddingHorizontal: 2,
          }}
        >
          <View
            testID={testID ? `${testID}-thumb` : undefined}
            style={{
              alignSelf: on ? 'flex-end' : 'flex-start',
              width: 27,
              height: 27,
              borderRadius: 14,
              backgroundColor: t.switchThumb,
              elevation: 2,
            }}
          />
        </View>
      )}
    </Pressable>
  );
}
