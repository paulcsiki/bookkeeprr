import { Pressable, Text, View } from 'react-native';
import { AlertTriangle, ChevronDown } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts, text } from '@/theme/typography';
import type { AuditEvent } from '@/api/schemas';
import { agoLabel } from '@/features/settings/server/format';
import { VerbBadge } from './VerbBadge';

/** Events that record something going wrong get the red marker. */
export function isFailure(e: AuditEvent): boolean {
  return /fail|denied|rate.?limit|locked|invalid/i.test(`${e.action} ${e.diff}`);
}

export function actorLabel(e: AuditEvent): string {
  return e.actor
    ? `${e.actor.username} · ${e.actor.role === 'admin' ? 'Admin' : 'Member'}`
    : 'unknown';
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/**
 * One audit event (design `Audit` row): verb badge, action and how long ago on
 * the first line, "actor - target" in mono under it, and the change as a
 * single line. Tapping expands the full actor, target, time and change.
 * testIDs: `audit-row-${id}` (row) and `audit-detail-${id}` (expanded block).
 */
export function AuditEventRow({
  event: e,
  expanded,
  last,
  onPress,
}: {
  event: AuditEvent;
  expanded?: boolean | undefined;
  last?: boolean | undefined;
  onPress?: (() => void) | undefined;
}) {
  const t = useTokens();
  const bad = isFailure(e);
  const diffColor =
    e.verb === 'delete' || e.diff.startsWith('-')
      ? t.err
      : e.verb === 'create' || e.diff.startsWith('+')
        ? t.ok
        : t.textMuted;
  return (
    <View style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: t.border }}>
      <Pressable
        testID={`audit-row-${e.id}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: !!expanded }}
        {...(onPress ? { onPress } : {})}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 12,
          backgroundColor: pressed ? t.hover : TRANSPARENT,
        })}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {bad ? <AlertTriangle size={14} color={t.err} /> : <VerbBadge verb={e.verb} />}
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}
            >
              {e.action}
            </Text>
            <Text style={[text.monoSm, { color: t.textMuted }]}>{agoLabel(e.occurredAt)}</Text>
          </View>
          <Text numberOfLines={1} style={[text.monoSm, { fontSize: 11.5, color: t.textMuted }]}>
            {actorLabel(e)} · {e.target}
          </Text>
          {!expanded && e.diff ? (
            <Text numberOfLines={1} style={[text.monoSm, { color: diffColor }]}>
              {e.diff}
            </Text>
          ) : null}
        </View>
        <View style={{ marginTop: 2, transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}>
          <ChevronDown size={16} color={t.textMuted} />
        </View>
      </Pressable>
      {expanded ? (
        <View
          testID={`audit-detail-${e.id}`}
          style={{
            marginHorizontal: 14,
            marginBottom: 12,
            padding: 12,
            gap: 6,
            borderRadius: 12,
            backgroundColor: t.sunken,
          }}
        >
          {(
            [
              ['Actor', actorLabel(e), t.text],
              ['Target', e.target, t.text],
              ['Time', formatTime(e.occurredAt), t.text],
              ['Change', e.diff || 'No change recorded.', e.diff ? diffColor : t.textMuted],
            ] as const
          ).map(([label, value, color]) => (
            <View key={label} style={{ flexDirection: 'row', gap: 12 }}>
              <Text
                style={{
                  width: 56,
                  fontFamily: fonts.sans.regular,
                  fontSize: 12.5,
                  color: t.textMuted,
                }}
              >
                {label}
              </Text>
              <Text
                selectable
                style={{ flex: 1, fontFamily: fonts.mono.regular, fontSize: 12.5, color }}
              >
                {value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
