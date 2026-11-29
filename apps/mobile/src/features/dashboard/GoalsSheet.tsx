import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BookOpen, Clock, Flame, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { AdaptiveSheet, Stepper, Toggle } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { Body } from './CustomizeSheet';
import type { ReadingGoals } from '@/api/schemas';
import { minsLabel } from './model';

type Key = 'yearly' | 'weekly' | 'streak';
type Row = {
  k: Key;
  icon: LucideIcon;
  title: string;
  desc: string;
  step: number;
  unit: string;
  presets: number[];
  fmt: (v: number) => string;
};

const DEFAULTS: Record<Key, number> = { yearly: 52, weekly: 180, streak: 30 };

/**
 * Reading goals sheet (mock `GoalSheet`): yearly books, weekly reading time
 * and a streak, each switchable with a stepper and quick picks. Save hands
 * the goals to `onSave` with null for the ones switched off.
 * testIDs: `home-goals-sheet`, `goal-toggle-<key>`, `goal-<key>-inc` / `-dec`
 * (stepper), `goal-<key>-pick-<n>`, `sheet-done` (Save).
 */
export function GoalsSheet({
  open,
  goals,
  year,
  saving,
  onClose,
  onSave,
}: {
  open: boolean;
  goals: { [K in keyof ReadingGoals]?: ReadingGoals[K] | undefined };
  year: number;
  saving?: boolean | undefined;
  onClose: () => void;
  onSave: (next: ReadingGoals) => void;
}) {
  const t = useTokens();
  const tablet = useLayout().isTablet;
  const initial = () => {
    const y = goals.yearlyBooks ?? null;
    const w = goals.weeklyMinutes ?? null;
    const s = goals.streakDays ?? null;
    return {
      values: {
        yearly: y ?? DEFAULTS.yearly,
        weekly: w ?? DEFAULTS.weekly,
        streak: s ?? DEFAULTS.streak,
      },
      // With nothing set, start with the yearly goal switched on (mock).
      on: {
        yearly: y !== null || (w === null && s === null),
        weekly: w !== null,
        streak: s !== null,
      },
    };
  };
  const [values, setValues] = useState<Record<Key, number>>(() => initial().values);
  const [on, setOn] = useState<Record<Key, boolean>>(() => initial().on);
  useEffect(() => {
    if (!open) return;
    const i = initial();
    setValues(i.values);
    setOn(i.on);
  }, [open]);

  const rows: Row[] = [
    {
      k: 'yearly',
      icon: BookOpen,
      title: 'Yearly books',
      desc: `Books, volumes and audiobooks finished in ${year}`,
      step: 1,
      unit: 'books this year',
      presets: [12, 24, 52, 100],
      fmt: (v) => `${v}`,
    },
    {
      k: 'weekly',
      icon: Clock,
      title: 'Weekly reading time',
      desc: 'Resets every Monday',
      step: 15,
      unit: 'per week',
      presets: [60, 180, 300, 420],
      fmt: minsLabel,
    },
    {
      k: 'streak',
      icon: Flame,
      title: 'Reading streak',
      desc: 'Consecutive days with any session',
      step: 1,
      unit: 'days in a row',
      presets: [7, 30, 100, 365],
      fmt: (v) => `${v}`,
    },
  ];

  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Reading goals"
      title="Reading goals"
      tall
      testID="home-goals-sheet"
      doneLabel="Save"
      doneDisabled={saving}
      onDone={() =>
        onSave({
          yearlyBooks: on.yearly ? values.yearly : null,
          weeklyMinutes: on.weekly ? values.weekly : null,
          streakDays: on.streak ? values.streak : null,
        })
      }
    >
      <Body tablet={tablet} paddingBottom={24} gap={12}>
        {rows.map((r) => (
          <View
            key={r.k}
            testID={`goal-card-${r.k}`}
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated,
              padding: 16,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: t.surface,
                }}
              >
                <r.icon size={18} color={t.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
                  {r.title}
                </Text>
                <Text style={[text.bodySm, { color: t.textMuted }]}>{r.desc}</Text>
              </View>
              <Toggle
                testID={`goal-toggle-${r.k}`}
                accessibilityLabel={r.title}
                on={on[r.k]}
                onChange={(v) => setOn({ ...on, [r.k]: v })}
              />
            </View>
            {on[r.k] ? (
              <View
                style={{
                  marginTop: 16,
                  paddingTop: 16,
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                  gap: 12,
                }}
              >
                <Stepper
                  testID={`goal-${r.k}`}
                  value={values[r.k]}
                  onChange={(v) => setValues({ ...values, [r.k]: v })}
                  step={r.step}
                  min={r.step}
                  format={r.fmt}
                  unit={r.unit}
                  label={r.title.toLowerCase()}
                />
                <View
                  style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}
                >
                  <Text style={[text.rowSub, { marginRight: 4, color: t.textMuted }]}>
                    Quick pick
                  </Text>
                  {r.presets.map((p) => {
                    const active = values[r.k] === p;
                    return (
                      <Pressable
                        key={p}
                        testID={`goal-${r.k}-pick-${p}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setValues({ ...values, [r.k]: p })}
                        style={{
                          height: 32,
                          justifyContent: 'center',
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? t.primary : t.border,
                          backgroundColor: active ? t.primary : t.surface,
                          paddingHorizontal: 12,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: fonts.mono.medium,
                            fontSize: 12.5,
                            color: active ? t.primaryFg : t.textMuted,
                          }}
                        >
                          {r.fmt(p)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        ))}
      </Body>
    </AdaptiveSheet>
  );
}
