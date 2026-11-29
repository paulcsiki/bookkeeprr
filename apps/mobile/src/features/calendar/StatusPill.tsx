import { Text, View } from 'react-native';
import { Check, Download, EyeOff, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ReleaseStatus } from './calendarModel';

/**
 * A release's state as a solid pill (mock `Status`): On disk (ok), a download
 * in progress (info), Missing (err), the rest on `elevated2`. Not monitored is
 * muted with an EyeOff glyph.
 */
export function StatusPill({ status, testID }: { status: ReleaseStatus; testID?: string }) {
  const t = useTokens();
  const m: { bg: string; fg: string; icon: LucideIcon | null } =
    status.kind === 'ondisk'
      ? { bg: t.ok, fg: t.statusFg, icon: Check }
      : status.kind === 'downloading'
        ? { bg: t.info, fg: t.statusFg, icon: Download }
        : status.kind === 'missing'
          ? { bg: t.err, fg: t.statusFg, icon: null }
          : status.kind === 'notMonitored'
            ? { bg: t.elevated2, fg: t.textMuted, icon: EyeOff }
            : { bg: t.elevated2, fg: t.text, icon: null };
  const Icon = m.icon;
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        flexShrink: 0,
        gap: 4,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 3,
        backgroundColor: m.bg,
      }}
    >
      {Icon ? (
        <Icon size={12} color={m.fg} strokeWidth={status.kind === 'ondisk' ? 3 : 2.2} />
      ) : null}
      <Text style={{ fontFamily: fonts.mono.medium, fontSize: 10.5, lineHeight: 13, color: m.fg }}>
        {status.label}
      </Text>
    </View>
  );
}
