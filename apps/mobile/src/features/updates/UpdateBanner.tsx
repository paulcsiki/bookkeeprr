import { View, Text, Pressable } from 'react-native';
import { ArrowUp, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

interface Props {
  mobile: string;
  /** The newest app build in the stores. */
  latest: string;
  onInstall: () => void;
  onOpenChangelog: () => void;
  onDismiss: () => void;
}

/**
 * "Update available" row: a newer app build is in the stores.
 * A slim, dismissible row that sits in the normal content flow at the top of
 * Home (never absolutely positioned, never over the tab bar or other
 * controls). See `HomeUpdateRow` for the data and dismissal wiring.
 * testIDs: `update-banner`, `btn-update-install`, `btn-update-changelog`,
 * `btn-update-dismiss`.
 */
export function UpdateBanner({ mobile, latest, onInstall, onOpenChangelog, onDismiss }: Props) {
  const t = useTokens();
  return (
    <View
      testID="update-banner"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 56,
        paddingLeft: 12,
        paddingRight: 6,
        paddingVertical: 8,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 9,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.primary,
        }}
      >
        <ArrowUp size={16} color={t.primaryFg} strokeWidth={2.2} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.text }}>
          Update available
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 1 }}>
          <View style={{ flexDirection: 'row' }}>
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
              {`v${mobile} → `}
            </Text>
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
              {`v${latest}`}
            </Text>
          </View>
          <Pressable
            testID="btn-update-changelog"
            accessibilityRole="button"
            onPress={onOpenChangelog}
            hitSlop={8}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 12.5, color: t.primary }}>
              What&apos;s new
            </Text>
          </Pressable>
        </View>
      </View>
      <Pressable
        testID="btn-update-install"
        accessibilityRole="button"
        onPress={onInstall}
        style={{
          height: 32,
          paddingHorizontal: 12,
          borderRadius: 16,
          justifyContent: 'center',
          backgroundColor: t.primary,
        }}
      >
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13, color: t.primaryFg }}>
          Install
        </Text>
      </Pressable>
      <Pressable
        testID="btn-update-dismiss"
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        onPress={onDismiss}
        hitSlop={6}
        style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
      >
        <X size={16} color={t.textMuted} strokeWidth={2} />
      </Pressable>
    </View>
  );
}
