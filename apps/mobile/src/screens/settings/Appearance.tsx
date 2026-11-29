import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Check, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react-native';
import { Card, Screen, useDeviceNoun } from '@/components/kit';
import { useTheme, type ThemeMode } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import {
  ACCENT_LABELS,
  ACCENT_THEMES,
  tokens as TOKEN_MAP,
  type AccentTheme,
} from '@/theme/tokens';
import { fonts, text } from '@/theme/typography';

const MODES: { value: ThemeMode; label: string; Icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'Match system', Icon: Monitor },
];

/** Settings > Appearance: mode (light / dark / system) and the accent colour. */
export default function Appearance() {
  const navigation = useNavigation();
  const { accent, scheme, mode, tokens: t, setAccent, setMode } = useTheme();
  const light = TOKEN_MAP[accent].light;
  const dark = TOKEN_MAP[accent].dark;
  // "this iPad" / "this tablet" on tablets; phones keep "this phone".
  const device = useDeviceNoun();

  const disabled = (name: AccentTheme) =>
    (name === 'sumi' && scheme === 'dark') || (name === 'galley' && scheme === 'light');
  const anyDisabled = ACCENT_THEMES.some(disabled);

  return (
    <Screen
      testID="screen-appearance"
      title="Appearance"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
    >
      <View style={{ gap: 20 }}>
        <Card title="Mode" testID="appearance-mode">
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {MODES.map(({ value, label, Icon }) => {
              const on = mode === value;
              return (
                <Pressable
                  key={value}
                  testID={`mode-${value}`}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: on }}
                  onPress={() => setMode(value)}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    gap: 8,
                    padding: 10,
                    borderRadius: 16,
                    borderWidth: 2,
                    borderColor: on ? t.primary : t.border,
                  }}
                >
                  <View
                    style={{
                      height: 56,
                      alignSelf: 'stretch',
                      flexDirection: 'row',
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: t.border,
                      overflow: 'hidden',
                    }}
                  >
                    {value !== 'dark' ? (
                      <ModePane bg={light.bg} bar={light.border} accent={t.primary} />
                    ) : null}
                    {value !== 'light' ? (
                      <ModePane bg={dark.bg} bar={dark.border} accent={t.primary} />
                    ) : null}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon size={14} color={t.text} />
                    {/* "Match system" is wider than a third of the card: wrap, never truncate. */}
                    <Text
                      numberOfLines={2}
                      style={{
                        flexShrink: 1,
                        textAlign: 'center',
                        fontFamily: fonts.sans.medium,
                        fontSize: 13,
                        color: t.text,
                      }}
                    >
                      {label}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <Card
          title="Accent colour"
          desc="Tints buttons, links and highlights. Content-type colours never change."
          testID="appearance-accent"
        >
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
            {ACCENT_THEMES.map((name) => {
              const off = disabled(name);
              const on = accent === name;
              const swatch = TOKEN_MAP[name][scheme];
              return (
                <Pressable
                  key={name}
                  testID={`swatch-${name}`}
                  accessibilityRole="button"
                  accessibilityLabel={ACCENT_LABELS[name]}
                  accessibilityState={{ selected: on, disabled: off }}
                  disabled={off}
                  onPress={() => setAccent(name)}
                  style={{ width: '25%', alignItems: 'center', gap: 6, opacity: off ? 0.35 : 1 }}
                >
                  <View
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 24,
                      borderWidth: 3,
                      borderColor: on ? t.text : TRANSPARENT,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: off ? t.swatchDisabledBg : swatch.primary,
                    }}
                  >
                    {on ? <Check size={20} color={swatch.primaryFg} strokeWidth={3} /> : null}
                  </View>
                  <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.text }}>
                    {ACCENT_LABELS[name]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {anyDisabled ? (
            <Text
              testID="appearance-accent-note"
              style={[text.rowSub, { fontSize: 12.5, color: t.textMuted }]}
            >
              {scheme === 'dark'
                ? 'Sumi only works in light mode.'
                : 'Shiro only works in dark mode.'}
            </Text>
          ) : null}
        </Card>

        <Text style={[text.rowSub, { paddingHorizontal: 4, color: t.textMuted }]}>
          Applies on {device}. Reader themes are set inside the reader.
        </Text>
      </View>
    </Screen>
  );
}

/** One half (or all) of a mode preview: page colour, an accent bar, a muted bar. */
function ModePane({ bg, bar, accent }: { bg: string; bar: string; accent: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: bg, padding: 8, gap: 4 }}>
      <View style={{ width: 28, height: 6, borderRadius: 3, backgroundColor: accent }} />
      <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: bar }} />
    </View>
  );
}
