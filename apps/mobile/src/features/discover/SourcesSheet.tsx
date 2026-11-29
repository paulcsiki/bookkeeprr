import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AdaptiveSheet, Badge, type BadgeTone } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { attentionCount, type SourceFix, type SourceRow, type SourceState } from './model';

const STATE_BADGE: Record<SourceState, { label: string; tone: BadgeTone }> = {
  ready: { label: 'Ready', tone: 'ok' },
  'no-key': { label: 'Needs key', tone: 'warn' },
  error: { label: 'Down', tone: 'err' },
  disabled: { label: 'Off', tone: 'neutral' },
};

/**
 * Metadata sources sheet (mock "Metadata sources"): every source with its
 * state badge and, for admins, a Fix link to Metadata sources, opened on that source.
 * Members cannot change sources (the settings APIs are admin-only).
 */
export function SourcesSheet({
  open,
  onClose,
  rows,
  isAdmin,
  onFix,
}: {
  open: boolean;
  onClose: () => void;
  rows: readonly SourceRow[];
  isAdmin: boolean;
  onFix: (fix: SourceFix) => void;
}) {
  const t = useTokens();
  const tablet = useLayout().isTablet;
  const attention = attentionCount(rows);
  const ready = rows.filter((r) => r.state === 'ready').length;
  return (
    <AdaptiveSheet
      selfScrolling
      open={open}
      onClose={onClose}
      label="Metadata sources"
      title="Metadata sources"
      sub={`Where Discover looks things up. ${ready} ready, ${attention} need attention.`}
      tall
      testID="discover-sources-sheet"
    >
      <Body tablet={tablet}>
        {rows.map((r) => {
          const b = STATE_BADGE[r.state];
          return (
            <View
              key={r.id}
              testID={`discover-source-${r.id}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 60,
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderBottomColor: t.border,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
                  {r.name}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    marginTop: 2,
                    fontFamily: fonts.mono.regular,
                    fontSize: 11.5,
                    color: t.textMuted,
                  }}
                >
                  {r.note}
                </Text>
              </View>
              {isAdmin && r.fix && r.state !== 'ready' ? (
                <Pressable
                  testID={`discover-source-fix-${r.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Fix ${r.name}`}
                  onPress={() => onFix(r.fix!)}
                  style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 }}
                >
                  <Text
                    style={{ fontFamily: fonts.sans.semibold, fontSize: 13.5, color: t.primary }}
                  >
                    Fix
                  </Text>
                </Pressable>
              ) : null}
              {/* Badge self-aligns to the top; centre it on the row. */}
              <View style={{ justifyContent: 'center' }}>
                <Badge tone={b.tone} size="md">
                  {b.label}
                </Badge>
              </View>
            </View>
          );
        })}
        {!isAdmin && attention > 0 ? (
          <Text
            style={{
              marginTop: 14,
              fontFamily: fonts.sans.regular,
              fontSize: 13,
              color: t.textMuted,
            }}
          >
            An admin can fix sources in Settings.
          </Text>
        ) : null}
        <View style={{ height: 16 }} />
      </Body>
    </AdaptiveSheet>
  );
}

/** Own scroll view on the phone; plain content in the tablet sheet (which scrolls). */
function Body({ tablet, children }: { tablet: boolean; children: ReactNode }) {
  if (tablet) return <View>{children}</View>;
  return (
    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
      {children}
    </ScrollView>
  );
}
