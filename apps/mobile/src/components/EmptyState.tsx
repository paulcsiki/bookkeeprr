import type { ComponentType } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text as textStyles } from '@/theme/typography';

export type EmptyStateVariant = 'primary' | 'muted' | 'ok' | 'err';

type Props = {
  variant?: EmptyStateVariant | undefined;
  icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  title: string;
  body?: string | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  actionTestID?: string | undefined;
  hint?: string | undefined;
  /**
   * `inline` (default): the mock's in-card empty block - dashed border, 44px
   * icon tile. `screen`: a frameless full-screen state (no results, error,
   * offline) - 56px tile, larger title.
   */
  layout?: 'inline' | 'screen' | undefined;
  testID?: string | undefined;
};

// Empty / error / offline state (mock home `Empty`, search "Not in your
// library"). The icon sits in a solid `elevated` tile; `variant` only colours
// the glyph (primary / muted / ok / err).
export function EmptyState({
  variant = 'muted',
  icon: Icon,
  title,
  body,
  actionLabel,
  onAction,
  actionTestID,
  hint,
  layout = 'inline',
  testID,
}: Props) {
  const t = useTokens();
  const glyph = { primary: t.primary, muted: t.textMuted, ok: t.ok, err: t.err }[variant];
  const screen = layout === 'screen';
  const tile = screen ? 56 : 44;

  return (
    <View
      testID={testID}
      accessibilityRole={variant === 'err' ? 'alert' : undefined}
      style={{
        alignItems: 'center',
        paddingHorizontal: screen ? 24 : 20,
        paddingVertical: screen ? 32 : 24,
        ...(screen
          ? null
          : {
              borderRadius: 16,
              borderWidth: 1,
              borderStyle: 'dashed' as const,
              borderColor: t.border,
            }),
      }}
    >
      <View
        style={{
          width: tile,
          height: tile,
          borderRadius: screen ? 16 : 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.elevated,
          borderWidth: 1,
          borderColor: t.border,
        }}
      >
        <Icon size={screen ? 24 : 20} color={glyph} strokeWidth={1.8} />
      </View>
      <Text
        style={{
          marginTop: screen ? 16 : 12,
          fontFamily: fonts.sans.semibold,
          fontSize: screen ? 16 : 15,
          color: t.text,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
      {body ? (
        <Text
          style={[
            textStyles.bodySm,
            {
              marginTop: 4,
              color: t.textMuted,
              textAlign: 'center',
              maxWidth: 280,
              fontSize: 13.5,
              lineHeight: 19,
            },
          ]}
        >
          {body}
        </Text>
      ) : null}
      {actionLabel ? (
        <Pressable
          testID={actionTestID}
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => ({
            marginTop: screen ? 20 : 16,
            height: screen ? 44 : 40,
            paddingHorizontal: 16,
            borderRadius: 12,
            justifyContent: 'center',
            backgroundColor: t.primary,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: t.primaryFg, fontFamily: fonts.sans.semibold, fontSize: 14 }}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
      {hint ? (
        <Text
          style={{
            marginTop: 14,
            fontFamily: fonts.mono.regular,
            fontSize: 10.5,
            letterSpacing: 1,
            textTransform: 'uppercase',
            color: t.textMuted,
          }}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
