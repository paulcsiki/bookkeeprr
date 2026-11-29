import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { ArrowDown, ArrowUp, RotateCcw, UserRound, Users } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { AdaptiveSheet, Eyebrow, Toggle } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import type { DashboardPrefs, WidgetId } from '@/api/schemas';
import {
  DEFAULT_ORDER,
  SOCIAL_ORDER,
  WIDGET_ICON,
  WIDGET_META,
  defaultPrefs,
  moveWidget,
  presetPrefs,
} from './model';

/**
 * Customize home (mock `CustomizeSheet`): presets, the widget list with up /
 * down arrows and a toggle each, and Reset to default. Changes are a local
 * draft; Done hands the complete prefs to `onSave` (the same per-user prefs
 * the web dashboard uses), closing without Done discards them.
 * testIDs: `home-customize-sheet`, `customize-preset-personal` /
 * `-household`, `customize-<id>` (toggle), `customize-up-<id>` /
 * `customize-down-<id>`, `customize-reset`, `sheet-done`.
 */
export function CustomizeSheet({
  open,
  prefs,
  onClose,
  onSave,
}: {
  open: boolean;
  prefs: DashboardPrefs;
  onClose: () => void;
  onSave: (next: DashboardPrefs) => void;
}) {
  const t = useTokens();
  const tablet = useLayout().isTablet;
  const [draft, setDraft] = useState<DashboardPrefs>(prefs);
  // Start from the saved prefs each time the sheet opens.
  useEffect(() => {
    if (open) setDraft(prefs);
  }, [open]);

  const order = draft.order as WidgetId[];
  const card = {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.elevated,
  };
  const preset = (
    o: readonly WidgetId[],
    label: string,
    sub: string,
    Icon: typeof Users,
    id: string,
  ) => (
    <Pressable
      testID={`customize-preset-${id}`}
      accessibilityRole="button"
      accessibilityLabel={`Start from ${label}`}
      onPress={() => setDraft(presetPrefs(o))}
      style={({ pressed }) => [
        card,
        { flex: 1, padding: 12 },
        pressed && { backgroundColor: t.hover },
      ]}
    >
      <Icon size={16} color={t.primary} />
      <Text style={{ marginTop: 6, fontFamily: fonts.sans.semibold, fontSize: 14, color: t.text }}>
        {label}
      </Text>
      <Text style={[text.rowSub, { color: t.textMuted }]}>{sub}</Text>
    </Pressable>
  );

  return (
    <AdaptiveSheet
      selfScrolling
      open={open}
      onClose={onClose}
      label="Customize home"
      title="Customize home"
      tall
      testID="home-customize-sheet"
      onDone={() => {
        onSave(draft);
        onClose();
      }}
    >
      <Body tablet={tablet} paddingBottom={24}>
        <Eyebrow>Start from</Eyebrow>
        <View style={{ marginTop: 8, flexDirection: 'row', gap: 8 }}>
          {preset(DEFAULT_ORDER, 'Personal', 'Your reading first', UserRound, 'personal')}
          {preset(SOCIAL_ORDER, 'Household', 'Leaderboard and feed first', Users, 'household')}
        </View>
        <View style={{ marginTop: 20, marginBottom: 8 }}>
          <Eyebrow>Sections · use arrows to reorder</Eyebrow>
        </View>
        <View style={[card, { overflow: 'hidden' }]}>
          {order.map((id, i) => {
            const Icon = WIDGET_ICON[id];
            const on = draft.enabled[id] !== false;
            const meta = WIDGET_META[id];
            return (
              <View
                key={id}
                testID={`customize-row-${id}`}
                style={{
                  minHeight: 60,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingLeft: 10,
                  paddingRight: 12,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: t.border,
                }}
              >
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: on ? t.primary : t.surface,
                  }}
                >
                  <Icon size={16} color={on ? t.primaryFg : t.textMuted} />
                </View>
                <View style={{ flex: 1, minWidth: 0, paddingLeft: 4, opacity: on ? 1 : 0.6 }}>
                  <Text
                    numberOfLines={1}
                    style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}
                  >
                    {meta.label}
                  </Text>
                  <Text numberOfLines={1} style={[text.rowSub, { color: t.textMuted }]}>
                    {meta.desc}
                  </Text>
                </View>
                <View>
                  {(
                    [
                      [-1, ArrowUp, 'up', i === 0],
                      [1, ArrowDown, 'down', i === order.length - 1],
                    ] as const
                  ).map(([dir, Arrow, name, disabled]) => (
                    <Pressable
                      key={name}
                      testID={`customize-${name}-${id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${meta.label} ${name}`}
                      accessibilityState={{ disabled }}
                      disabled={disabled}
                      hitSlop={{ left: 6, right: 6 }}
                      onPress={() => setDraft({ ...draft, order: moveWidget(order, i, dir) })}
                      style={{
                        width: 32,
                        height: 24,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: disabled ? 0.25 : 1,
                      }}
                    >
                      <Arrow size={14} color={t.textMuted} />
                    </Pressable>
                  ))}
                </View>
                <Toggle
                  testID={`customize-${id}`}
                  accessibilityLabel={`Show ${meta.label}`}
                  on={on}
                  onChange={(v) => setDraft({ ...draft, enabled: { ...draft.enabled, [id]: v } })}
                />
              </View>
            );
          })}
        </View>
        <Pressable
          testID="customize-reset"
          accessibilityRole="button"
          onPress={() => setDraft(defaultPrefs())}
          style={{
            alignSelf: 'center',
            marginTop: 16,
            minHeight: 44,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
          }}
        >
          <RotateCcw size={16} color={t.textMuted} />
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.textMuted }}>
            Reset to default
          </Text>
        </Pressable>
        <Text style={[text.rowSub, { textAlign: 'center', color: t.textMuted }]}>
          Synced with the web dashboard.
        </Text>
      </Body>
    </AdaptiveSheet>
  );
}

/** The sheet body: its own scroll view on the phone, plain content in the tablet sheet (which scrolls). */
export function Body({
  tablet,
  paddingBottom,
  gap,
  children,
}: {
  tablet: boolean;
  paddingBottom: number;
  gap?: number | undefined;
  children: ReactNode;
}) {
  if (tablet) return <View style={gap ? { gap } : undefined}>{children}</View>;
  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom, ...(gap ? { gap } : null) }}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}
