import { forwardRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown, Layers } from 'lucide-react-native';
import { Banner, Button } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { ApiError } from '@/api/client';

/** Copy for a failed Suwayomi request: 403 is a permission error (never a sign-out). */
export function suwayomiErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 0)
      return "We couldn't reach the server. Check your connection and try again.";
    if (err.status === 403) return 'Only admins can use Suwayomi.';
    const b = (err.body && typeof err.body === 'object' ? err.body : {}) as {
      error?: unknown;
      message?: unknown;
    };
    if (err.status === 409) return 'Suwayomi is not set up on this server.';
    if (typeof b.error === 'string' && b.error) return b.error;
    if (typeof b.message === 'string' && b.message) return b.message;
  }
  return err instanceof Error && err.message ? err.message : 'Suwayomi did not answer.';
}

/** A 403 from a Suwayomi route: the user is no longer an admin. */
export function isForbidden(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403;
}

/**
 * The chosen Suwayomi source under the type chips: "Source: <name> · LANG"
 * and a Change affordance that opens the source picker (the popover anchors to
 * it on tablets). testID `discover-suwayomi-source`.
 */
export const SourcePill = forwardRef<View, { label: string; onPress: () => void }>(
  function SourcePill({ label, onPress }, ref) {
    const t = useTokens();
    return (
      <Pressable
        ref={ref}
        testID="discover-suwayomi-source"
        accessibilityRole="button"
        accessibilityLabel={`Suwayomi source: ${label}. Change`}
        onPress={onPress}
        style={({ pressed }) => ({
          alignSelf: 'flex-start',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          height: 36,
          paddingHorizontal: 12,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.elevated,
        })}
      >
        <Layers size={15} color={t.textMuted} />
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>
          {label}
        </Text>
        <ChevronDown size={15} color={t.textMuted} />
      </Pressable>
    );
  },
);

/**
 * Suwayomi could not be reached (the sources reply's `error`, or a 502):
 * the message, Retry, and the Download clients page that holds the
 * Suwayomi connection (admins only see Suwayomi at all).
 */
export function SuwayomiErrorBanner({
  message,
  onRetry,
  onSettings,
}: {
  message: string;
  onRetry: () => void;
  onSettings: () => void;
}) {
  return (
    <View testID="discover-suwayomi-error" style={{ gap: 8 }}>
      <Banner
        tone="err"
        title="Couldn't reach Suwayomi:"
        action={{ label: 'Retry', onPress: onRetry }}
        testID="discover-suwayomi-error-banner"
      >
        {message}
      </Banner>
      <View style={{ alignSelf: 'flex-start' }}>
        <Button
          testID="discover-suwayomi-settings"
          variant="secondary"
          size="sm"
          label="Open Suwayomi settings"
          onPress={onSettings}
        />
      </View>
    </View>
  );
}

/** Browse with no source chosen (web: browsing needs one source). */
export function PickSourcePrompt({ onPick }: { onPick: () => void }) {
  const t = useTokens();
  return (
    <View
      testID="discover-suwayomi-pick"
      style={{
        padding: 20,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        alignItems: 'center',
        gap: 6,
      }}
    >
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.elevated2,
        }}
      >
        <Layers size={22} color={t.textMuted} />
      </View>
      <Text
        style={{
          marginTop: 10,
          fontFamily: fonts.sans.semibold,
          fontSize: 17,
          color: t.text,
          textAlign: 'center',
        }}
      >
        Pick a source to browse
      </Text>
      <Text
        style={{
          fontFamily: fonts.sans.regular,
          fontSize: 14,
          lineHeight: 20,
          color: t.textMuted,
          textAlign: 'center',
        }}
      >
        Browsing shows one Suwayomi source&apos;s popular and latest titles. Search still asks your
        preferred sources.
      </Text>
      <View style={{ marginTop: 12 }}>
        <Button
          testID="discover-suwayomi-pick-btn"
          size="sm"
          label="Pick a source"
          onPress={onPick}
        />
      </View>
    </View>
  );
}
