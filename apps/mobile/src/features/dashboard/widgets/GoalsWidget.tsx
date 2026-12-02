import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Check, Clock, Flame, Target } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { EmptyState, Ring } from '@/components/kit';
import type { DashboardResponse } from '@/api/schemas';
import { minsLabel } from '../model';
import { HeaderTextButton } from './parts';
import { WidgetCard, useWidgetPanel } from './panel';

/** Below this card width, three goal tiles side-by-side clip their labels; stack as rows. */
export const GOALS_STACK_BELOW_WIDTH = 340;

type GoalItem = {
  key: 'yearly' | 'weekly' | 'streak';
  label: string;
  value: number;
  max: number;
  inner: ReactNode;
  fact: string;
};

/**
 * Reading goals (mock `GoalsW`): one ring per goal that is set (yearly books,
 * weekly time, streak); a met goal turns green with a check. Edit opens the
 * goals sheet. No goals: "No goals set" with a Set a goal action.
 */
export function GoalsWidget({
  goals,
  year,
  onEdit,
  editDisabled,
}: {
  goals: DashboardResponse['goals'];
  year: number;
  onEdit: () => void;
  editDisabled?: boolean | undefined;
}) {
  const t = useTokens();
  const panel = useWidgetPanel();
  const g = goals.goals;
  const items: GoalItem[] = [];
  if (g.yearlyBooks != null) {
    items.push({
      key: 'yearly',
      label: `${year} books`,
      value: goals.yearBooksDone,
      max: g.yearlyBooks,
      inner: (
        <Text style={{ fontFamily: fonts.display.semibold, fontSize: 15, color: t.text }}>
          {goals.yearBooksDone}
        </Text>
      ),
      fact: `of ${g.yearlyBooks}`,
    });
  }
  if (g.weeklyMinutes != null) {
    items.push({
      key: 'weekly',
      label: 'This week',
      value: goals.weekMinutesDone,
      max: g.weeklyMinutes,
      inner: <Clock size={16} color={t.textMuted} strokeWidth={2} />,
      fact: `${minsLabel(goals.weekMinutesDone)} / ${minsLabel(g.weeklyMinutes)}`,
    });
  }
  if (g.streakDays != null) {
    items.push({
      key: 'streak',
      label: 'Streak',
      value: goals.streakDays,
      max: g.streakDays,
      inner: <Flame size={16} color={goals.streakDays ? t.warn : t.textMuted} strokeWidth={2} />,
      fact: `${goals.streakDays} / ${g.streakDays} days`,
    });
  }

  if (items.length === 0) {
    return (
      <WidgetCard testID="home-widget-goals" icon={Target} title="Reading goals">
        <EmptyState
          icon={Target}
          title="No goals set"
          body="Pick a yearly book count, a weekly reading time or a streak to chase."
          actionLabel="Set a goal"
          onAction={onEdit}
          actionTestID="home-goals-set"
        />
      </WidgetCard>
    );
  }

  const stacked = panel.width != null && panel.width < GOALS_STACK_BELOW_WIDTH && items.length > 1;

  return (
    <WidgetCard
      testID="home-widget-goals"
      icon={Target}
      title="Reading goals"
      action={
        <HeaderTextButton
          testID="home-goals-edit"
          label="Edit"
          onPress={onEdit}
          disabled={editDisabled}
        />
      }
    >
      <View testID="home-goals-list" style={{ flexDirection: stacked ? 'column' : 'row', gap: 8 }}>
        {items.map((it) => {
          const done = it.max > 0 && it.value >= it.max;
          if (stacked) {
            return (
              <View
                key={it.key}
                testID={`home-goal-${it.key}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  borderRadius: 14,
                  backgroundColor: t.elevated,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <Ring
                  value={it.value}
                  max={it.max}
                  size={44}
                  thickness={5}
                  color={done ? t.ok : t.primary}
                  track={t.elevated2}
                >
                  {done ? (
                    <View testID={`home-goal-${it.key}-met`}>
                      <Check size={16} color={t.ok} strokeWidth={3} />
                    </View>
                  ) : (
                    it.inner
                  )}
                </Ring>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: fonts.sans.semibold,
                      fontSize: 13,
                      color: t.text,
                    }}
                  >
                    {it.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      marginTop: 2,
                      fontFamily: fonts.mono.regular,
                      fontSize: 11,
                      color: t.textMuted,
                    }}
                  >
                    {it.fact}
                  </Text>
                </View>
              </View>
            );
          }
          return (
            <View
              key={it.key}
              testID={`home-goal-${it.key}`}
              style={{
                flex: 1,
                minWidth: 0,
                alignItems: 'center',
                borderRadius: 16,
                backgroundColor: t.elevated,
                paddingHorizontal: 8,
                paddingVertical: 12,
              }}
            >
              <Ring
                value={it.value}
                max={it.max}
                size={64}
                thickness={6}
                color={done ? t.ok : t.primary}
                track={t.elevated2}
              >
                {done ? (
                  <View testID={`home-goal-${it.key}-met`}>
                    <Check size={20} color={t.ok} strokeWidth={3} />
                  </View>
                ) : (
                  it.inner
                )}
              </Ring>
              <Text
                numberOfLines={1}
                style={{
                  marginTop: 8,
                  fontFamily: fonts.sans.semibold,
                  fontSize: 13,
                  color: t.text,
                }}
              >
                {it.label}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}
              >
                {it.fact}
              </Text>
            </View>
          );
        })}
      </View>
    </WidgetCard>
  );
}
