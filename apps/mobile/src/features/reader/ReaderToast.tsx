import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

const DURATION_MS = 2200;

/**
 * The reader's own toast (mock `.toast`): a centred pill near the bottom of
 * the reading surface. The reader is a full-screen modal above the app's
 * toast host, so it renders its own. `show(message)` replaces any visible one.
 */
export function useReaderToast() {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const show = useCallback((m: string) => {
    setMessage(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), DURATION_MS);
  }, []);
  const node = message ? <ReaderToast message={message} /> : null;
  return { show, node, message };
}

export function ReaderToast({ message }: { message: string }) {
  const t = useTokens();
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 150,
        alignItems: 'center',
        zIndex: 60,
      }}
    >
      <View
        testID="reader-toast"
        accessibilityLiveRegion="polite"
        style={{
          maxWidth: '90%',
          borderRadius: 999,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          paddingHorizontal: 16,
          paddingVertical: 10,
          shadowColor: t.scrim,
          shadowOpacity: 0.5,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 },
          elevation: 8,
        }}
      >
        <Text
          style={{
            fontFamily: fonts.sans.medium,
            fontSize: 13.5,
            lineHeight: 18,
            textAlign: 'center',
            color: t.text,
          }}
        >
          {message}
        </Text>
      </View>
    </View>
  );
}
