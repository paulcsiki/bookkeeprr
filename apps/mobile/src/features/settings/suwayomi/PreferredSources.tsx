import { Pressable, Text, View } from 'react-native';
import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { Badge, RowAction, Toggle } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import type { SuwayomiSource } from '@/api/schemas/suwayomi';
import { moveSource, sourceRows, type PreferredSource } from './model';

function Arrow({
  icon: Icon,
  label,
  disabled,
  onPress,
  testID,
}: {
  icon: typeof ArrowUp;
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        width: 36,
        height: 36,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.25 : 1,
      }}
    >
      <Icon size={16} color={t.text} />
    </Pressable>
  );
}

/**
 * Suwayomi sources in the order proposals search them: the chosen ones first
 * (up / down to reorder, switch off to drop), then the other installed
 * sources. `installed` is undefined while loading or when it failed.
 */
export function PreferredSources({
  value,
  onChange,
  installed,
  status,
  error,
  onRefresh,
  refreshing,
  disabled,
}: {
  value: PreferredSource[];
  onChange: (next: PreferredSource[]) => void;
  installed: SuwayomiSource[] | undefined;
  status: 'no-url' | 'loading' | 'error' | 'ready';
  error?: string | undefined;
  onRefresh: () => void;
  refreshing: boolean;
  disabled: boolean;
}) {
  const t = useTokens();
  const rows = sourceRows(value, installed);
  const chosen = rows.filter((r) => r.on);
  return (
    <View testID="suwa-sources" style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
          Preferred sources
        </Text>
        {status !== 'no-url' ? (
          <RowAction
            testID="suwa-refresh"
            label="Refresh"
            tone="primary"
            loading={refreshing}
            disabled={disabled}
            onPress={onRefresh}
          />
        ) : null}
      </View>
      <Text style={[text.rowSub, { color: t.textMuted }]}>
        Searched in this order when proposing series links. Install sources in Suwayomi itself.
      </Text>
      {status === 'no-url' ? (
        <Text testID="suwa-sources-note" style={[text.rowSub, { color: t.textMuted }]}>
          Save a server URL to choose sources.
        </Text>
      ) : status === 'loading' ? (
        <Text testID="suwa-sources-note" style={[text.rowSub, { color: t.textMuted }]}>
          Loading sources...
        </Text>
      ) : status === 'error' ? (
        <Text testID="suwa-sources-note" style={[text.rowSub, { color: t.err }]}>
          {error ?? 'Could not load the sources.'}
        </Text>
      ) : rows.length === 0 ? (
        <Text testID="suwa-sources-note" style={[text.rowSub, { color: t.textMuted }]}>
          No sources installed in Suwayomi.
        </Text>
      ) : (
        <View
          style={{
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.border,
            overflow: 'hidden',
          }}
        >
          {rows.map((r, i) => (
            <View
              key={r.id}
              testID={`src-row-${r.id}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                minHeight: 52,
                paddingLeft: 12,
                paddingRight: 12,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: t.border,
                backgroundColor: t.elevated,
              }}
            >
              <Text
                style={{
                  width: 16,
                  fontFamily: fonts.mono.regular,
                  fontSize: 12,
                  color: t.textMuted,
                }}
              >
                {r.on ? r.index + 1 : ''}
              </Text>
              <View
                style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    text.body,
                    { flexShrink: 1, fontSize: 14.5, color: r.on ? t.text : t.textMuted },
                  ]}
                >
                  {r.name}
                </Text>
                {r.lang ? (
                  <Text
                    style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}
                  >
                    {r.lang}
                  </Text>
                ) : null}
                {r.nsfw ? <Badge tone="err">NSFW</Badge> : null}
              </View>
              <Arrow
                testID={`src-up-${r.id}`}
                icon={ArrowUp}
                label={`Move ${r.name} up`}
                disabled={!r.on || r.index === 0}
                onPress={() =>
                  onChange(moveSource(chosen, r.index, -1).map(({ id, name }) => ({ id, name })))
                }
              />
              <Arrow
                testID={`src-down-${r.id}`}
                icon={ArrowDown}
                label={`Move ${r.name} down`}
                disabled={!r.on || r.index === chosen.length - 1}
                onPress={() =>
                  onChange(moveSource(chosen, r.index, 1).map(({ id, name }) => ({ id, name })))
                }
              />
              <Toggle
                testID={`src-on-${r.id}`}
                accessibilityLabel={`Use ${r.name}`}
                on={r.on}
                onChange={(on) =>
                  onChange(
                    on
                      ? [
                          ...chosen.map(({ id, name }) => ({ id, name })),
                          { id: r.id, name: r.name },
                        ]
                      : chosen.filter((c) => c.id !== r.id).map(({ id, name }) => ({ id, name })),
                  )
                }
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
