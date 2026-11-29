import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AdaptiveSheet, Segmented, Toggle } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { SLEEP_CHOICES, SPEEDS, type SleepChoice } from './lib/audio-chapters';
import { SKIP_BACK_CHOICES, SKIP_FORWARD_CHOICES } from './lib/reader-settings';

function Group({
  label,
  right,
  children,
}: {
  label: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const t = useTokens();
  return (
    <View style={{ marginTop: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <Text style={[text.eyebrow, { flex: 1, color: t.textMuted }]}>{label}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

export interface PlaybackSheetProps {
  open: boolean;
  onClose: () => void;
  rate: number;
  setRate: (r: number) => void;
  sleep: SleepChoice;
  setSleep: (s: SleepChoice) => void;
  skipBack: number;
  setSkipBack: (s: number) => void;
  skipForward: number;
  setSkipForward: (s: number) => void;
  followChapter: boolean;
  setFollowChapter: (v: boolean) => void;
}

/**
 * Audiobook playback settings (mock "Playback" sheet): speed chips, sleep timer
 * (minutes or end of chapter), skip-button intervals, and whether the chapter
 * list keeps the current chapter in view. Selected chips are solid primary.
 */
export function PlaybackSheet({
  open,
  onClose,
  rate,
  setRate,
  sleep,
  setSleep,
  skipBack,
  setSkipBack,
  skipForward,
  setSkipForward,
  followChapter,
  setFollowChapter,
}: PlaybackSheetProps) {
  const t = useTokens();
  const { isTablet } = useLayout();
  const chip = (on: boolean) => ({
    borderWidth: 1,
    borderColor: on ? t.primary : t.border,
    backgroundColor: on ? t.primary : t.elevated,
  });
  return (
    <AdaptiveSheet
      selfScrolling
      testID="reader-playback-sheet"
      open={open}
      onClose={onClose}
      label="Playback settings"
      title="Playback"
      tall
    >
      {/* Tablet sheets scroll their own body. */}
      <ScrollView
        scrollEnabled={!isTablet}
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: isTablet ? 0 : 20, paddingBottom: 24 }}
      >
        <Group
          label="Speed"
          right={
            <Text style={{ fontFamily: fonts.mono.medium, fontSize: 13, color: t.text }}>
              {rate}×
            </Text>
          }
        >
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {SPEEDS.map((s) => {
              const on = Math.abs(rate - s) < 1e-6;
              return (
                <Pressable
                  key={s}
                  testID={`reader-speed-${s}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${s} times speed`}
                  onPress={() => setRate(s)}
                  style={{
                    flex: 1,
                    height: 40,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    ...chip(on),
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.mono.medium,
                      fontSize: 13,
                      color: on ? t.primaryFg : t.text,
                    }}
                  >
                    {s}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Group>

        <Group label="Sleep timer">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {SLEEP_CHOICES.map((c) => {
              const on = sleep === c.value;
              return (
                <Pressable
                  key={c.label}
                  testID={`reader-sleep-${c.value ?? 'off'}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => setSleep(c.value)}
                  style={{
                    height: 40,
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    justifyContent: 'center',
                    ...chip(on),
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.sans.medium,
                      fontSize: 14,
                      color: on ? t.primaryFg : t.text,
                    }}
                  >
                    {c.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Group>

        <Group label="Skip buttons">
          <View style={{ gap: 8 }}>
            <Segmented
              testID="reader-skip-back"
              size="sm"
              label="Skip back"
              value={String(skipBack)}
              onChange={(v) => setSkipBack(Number(v))}
              options={SKIP_BACK_CHOICES.map((x) => ({ value: String(x), label: `Back ${x}s` }))}
            />
            <Segmented
              testID="reader-skip-forward"
              size="sm"
              label="Skip forward"
              value={String(skipForward)}
              onChange={(v) => setSkipForward(Number(v))}
              options={SKIP_FORWARD_CHOICES.map((x) => ({
                value: String(x),
                label: `Ahead ${x}s`,
              }))}
            />
          </View>
        </Group>

        <Group label="Chapter list">
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated,
              padding: 14,
            }}
          >
            <Text style={[text.body, { flex: 1, color: t.text }]}>
              Keep the current chapter in view
            </Text>
            <Toggle
              testID="reader-follow-chapter"
              accessibilityLabel="Keep the current chapter in view"
              on={followChapter}
              onChange={setFollowChapter}
            />
          </View>
        </Group>
      </ScrollView>
    </AdaptiveSheet>
  );
}
