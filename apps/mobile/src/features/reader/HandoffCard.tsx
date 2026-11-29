import { Pressable, Text, View } from 'react-native';
import { Smartphone, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

export type HandoffCardProps = {
  deviceName: string;
  position: number; // 0..1
  /** Where the peer is, e.g. `Page 141` or `Ch. 65`. */
  where?: string | undefined;
  lastSyncedAgo?: string | undefined;
  onJump: () => void;
  onDismiss: () => void;
};

/**
 * "You're further ahead on <device>" (mock handoff card): shown when another
 * device's position is meaningfully ahead of this one. Jump moves the reader
 * there; X stays here.
 */
export function HandoffCard({
  deviceName,
  position,
  where,
  lastSyncedAgo = 'just now',
  onJump,
  onDismiss,
}: HandoffCardProps) {
  const t = useTokens();
  const pct = Math.round(position * 100);
  return (
    <View
      testID="reader-handoff"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        padding: 12,
        shadowColor: t.scrim,
        shadowOpacity: 0.6,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 10 },
        elevation: 10,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.elevated,
        }}
      >
        <Smartphone size={20} color={t.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.text }}
        >
          You’re further ahead on {deviceName}
        </Text>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
        >
          {where ? `${where} · ` : ''}
          {pct}% · synced {lastSyncedAgo}
        </Text>
      </View>
      <Pressable
        testID="reader-handoff-jump"
        accessibilityRole="button"
        onPress={onJump}
        style={{
          height: 36,
          borderRadius: 10,
          paddingHorizontal: 12,
          justifyContent: 'center',
          backgroundColor: t.primary,
        }}
      >
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13, color: t.primaryFg }}>
          Jump
        </Text>
      </Pressable>
      <Pressable
        testID="reader-handoff-dismiss"
        accessibilityRole="button"
        accessibilityLabel="Stay here"
        onPress={onDismiss}
        style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
      >
        <X size={16} color={t.textMuted} />
      </Pressable>
    </View>
  );
}
