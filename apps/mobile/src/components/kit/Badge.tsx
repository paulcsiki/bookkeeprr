import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import type { ContentType } from '@/api/schemas';
import { useTokens } from '@/theme/ThemeProvider';
import type { Tokens } from '@/theme/tokens';
import { fonts } from '@/theme/typography';
import { typeColor } from './TypePill';

export type BadgeTone = 'ok' | 'warn' | 'err' | 'info' | 'primary' | 'neutral' | ContentType;

/** Solid fill + ink for a tone. Every badge background is opaque. */
export function badgeColors(t: Tokens, tone: BadgeTone): { bg: string; fg: string } {
  switch (tone) {
    case 'ok':
      return { bg: t.ok, fg: t.statusFg };
    case 'err':
      return { bg: t.err, fg: t.statusFg };
    case 'info':
      return { bg: t.info, fg: t.statusFg };
    case 'warn':
      return { bg: t.warn, fg: t.warnOn };
    case 'primary':
      return { bg: t.primary, fg: t.primaryFg };
    case 'neutral':
      return { bg: t.elevated2, fg: t.text };
    default:
      return { bg: typeColor(t, tone), fg: t.statusFg };
  }
}

/**
 * Status pill / count badge (mock `Badge`, `HealthBadge`, settings row badge):
 * mono 10px, solid tone fill, optional leading icon. `size="md"` is the
 * 10.5px settings-row variant.
 */
export function Badge({
  tone = 'neutral',
  icon: Icon,
  size = 'sm',
  children,
  testID,
}: {
  tone?: BadgeTone | undefined;
  icon?: LucideIcon | undefined;
  size?: 'sm' | 'md' | undefined;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const c = badgeColors(t, tone);
  const md = size === 'md';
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
        paddingHorizontal: md ? 8 : 6,
        paddingVertical: 3,
        backgroundColor: c.bg,
      }}
    >
      {Icon ? <Icon size={10} color={c.fg} strokeWidth={2.4} /> : null}
      <Text
        style={{
          fontFamily: fonts.mono.medium,
          fontSize: md ? 10.5 : 10,
          lineHeight: md ? 13 : 12,
          color: c.fg,
        }}
      >
        {children}
      </Text>
    </View>
  );
}

/** Coloured dot + label (mock library `StatusDot`, e.g. "Ongoing"). */
export function DotLabel({
  tone,
  children,
  testID,
}: {
  tone: Exclude<BadgeTone, 'neutral'>;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <View
        style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: badgeColors(t, tone).bg }}
      />
      <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}>
        {children}
      </Text>
    </View>
  );
}
