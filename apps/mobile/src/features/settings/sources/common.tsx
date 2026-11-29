import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { ContentType } from '@/api/schemas';
import { useMe } from '@/api/hooks';
import { Banner, TYPE_PLURAL, typeColor } from '@/components/kit';
import { useIsOnline } from '@/features/system/online';
import { useTokens } from '@/theme/ThemeProvider';
import { SettingsOfflineState } from '../SettingsOfflineState';

const MINUTE = 60_000;

/** "just now", "4m ago", "3h ago", "2d ago" (the indexer list's "polled ..."). */
export function agoLabel(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'unknown';
  const mins = Math.max(0, Math.floor((now - then) / MINUTE));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** The note a member sees on an admin-only page reached by a deep link. */
export function AdminOnlyNote({ what, testID }: { what: string; testID: string }) {
  return (
    <Banner tone="info" testID={testID}>
      {what} need an administrator account.
    </Banner>
  );
}

/**
 * Admin gate of a sources page: an administrator sees `children`, a member the
 * note, and while the account is unknown the page shows nothing (or the
 * offline state when the phone cannot ask the server).
 */
export function AdminGate({
  what,
  testID,
  children,
}: {
  what: string;
  testID: string;
  children: ReactNode;
}) {
  const me = useMe();
  const online = useIsOnline();
  if (me.data === undefined) return online ? null : <SettingsOfflineState />;
  if (me.data.role !== 'admin') return <AdminOnlyNote what={what} testID={testID} />;
  return <>{children}</>;
}

/** A row of small solid squares, one per content type (mock `TypeDots`). */
export function TypeDots({ types, testID }: { types: readonly ContentType[]; testID?: string }) {
  const t = useTokens();
  if (types.length === 0) return null;
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={types.map((x) => TYPE_PLURAL[x]).join(', ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
    >
      {types.map((x) => (
        <View
          key={x}
          style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: typeColor(t, x) }}
        />
      ))}
    </View>
  );
}

/** Small muted explanatory text under a control. */
export function Note({ children, testID }: { children: string; testID?: string }) {
  const t = useTokens();
  return (
    <Text testID={testID} style={{ fontSize: 13, lineHeight: 18, color: t.textMuted }}>
      {children}
    </Text>
  );
}
