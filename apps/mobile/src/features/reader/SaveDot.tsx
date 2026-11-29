import { ActivityIndicator, Pressable } from 'react-native';
import { Cloud, CloudOff } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useDeviceNoun } from '@/components/kit';
import { useIsOnline } from '@/features/system/online';
import type { SyncState } from '@/api/hooks/useReadingProgress';
import { useReaderTheme } from './ReaderThemeContext';

export type SaveState = 'saved' | 'saving' | 'offline';

/**
 * The save indicator's state: Offline while the phone is offline or the last
 * write did not reach the server (the place is kept and re-sent on the next
 * commit), Saving while a write is pending, else Saved.
 */
export function saveStateOf(online: boolean, sync: SyncState): SaveState {
  if (!online || sync === 'failed') return 'offline';
  return sync === 'saving' ? 'saving' : 'saved';
}

export function useSaveState(sync: SyncState): SaveState {
  return saveStateOf(useIsOnline(), sync);
}

/** What tapping the indicator explains, in a toast. */
export function saveStateMessage(s: SaveState, device = 'this phone'): string {
  if (s === 'offline') return `Offline. Your place is kept on ${device} and syncs later.`;
  if (s === 'saving') return 'Saving your place';
  return 'Your place is saved and synced';
}

/**
 * Sync state as one 36px icon so it never crowds the title (mock `SaveDot`):
 * a faint cloud when saved, a spinner while saving, a solid warn disc with a
 * crossed-out cloud when offline. Tapping it explains the state.
 */
export function SaveDot({
  state,
  onPress,
}: {
  state: SaveState;
  onPress?: (() => void) | undefined;
}) {
  const t = useTokens();
  const device = useDeviceNoun();
  const { palette } = useReaderTheme();
  const label =
    state === 'offline'
      ? `Offline. Your place is kept on ${device} and syncs when you are back online.`
      : state === 'saving'
        ? 'Saving your place'
        : 'Your place is saved';
  return (
    <Pressable
      testID="reader-save-dot"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: state === 'offline' ? t.warn : undefined,
      }}
    >
      {state === 'offline' ? (
        <CloudOff testID="reader-save-offline" size={18} color={t.warnOn} />
      ) : state === 'saving' ? (
        <ActivityIndicator testID="reader-save-saving" size="small" color={palette.faint} />
      ) : (
        <Cloud testID="reader-save-saved" size={18} color={palette.faint} />
      )}
    </Pressable>
  );
}
