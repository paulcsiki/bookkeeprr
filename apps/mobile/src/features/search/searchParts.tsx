import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, Clock, Plus, RotateCcw } from 'lucide-react-native';
import { Cover, Eyebrow, Spinner, TypePill } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid } from '@/theme/color';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';

/** Relative "when" label for recently opened items (mock: 2h ago, Yesterday, 3d ago, 1w ago). */
export function agoLabel(at: number | string, now: number): string {
  const ms =
    typeof at === 'number' ? (at < 1e12 ? at * 1000 : at) : Date.parse(at.replace(' ', 'T'));
  if (!Number.isFinite(ms)) return '';
  const mins = Math.max(0, Math.round((now - ms) / 60_000));
  if (mins < 1) return 'Now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return `${Math.round(days / 7)}w ago`;
}

/** Title with the matched part highlighted (solid primary-tinted mark). */
export function Highlight({ text, q }: { text: string; q: string }) {
  const t = useTokens();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <Text style={{ backgroundColor: mixSolid(t.primary, t.bg, 0.3), color: t.text }}>
        {text.slice(i, i + q.length)}
      </Text>
      {text.slice(i + q.length)}
    </>
  );
}

export function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 4 }}>
      <View style={{ flex: 1 }}>
        <Eyebrow>{children}</Eyebrow>
      </View>
      {action}
    </View>
  );
}

/**
 * One search result row (mock `HitRow`): 38x56 cover, title (match
 * highlighted), mono meta line, and a trailing slot (relative time, a type
 * pill, or an add button).
 */
export function HitRow({
  title,
  q = '',
  meta,
  coverUrl,
  type,
  trailing,
  onPress,
  testID,
  icon,
}: {
  title: string;
  q?: string | undefined;
  meta?: string | null | undefined;
  coverUrl?: string | null | undefined;
  type?: ContentType | undefined;
  trailing?: ReactNode | undefined;
  onPress: () => void;
  testID: string;
  /** Replaces the cover (group rows). */
  icon?: ReactNode | undefined;
}) {
  const t = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 6,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <View style={{ width: 38 }}>
          {icon ?? <Cover uri={coverUrl ?? null} type={type} title={title} radius={6} size="sm" />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}
          >
            <Highlight text={title} q={q} />
          </Text>
          {meta ? (
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
            >
              {meta}
            </Text>
          ) : null}
        </View>
        {trailing === undefined && type ? <TypePill type={type} size="xs" /> : null}
      </Pressable>
      {trailing}
    </View>
  );
}

export function WhenLabel({ children }: { children: string }) {
  const t = useTokens();
  return (
    <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
      {children}
    </Text>
  );
}

export function RecentTermRow({ term, onPress }: { term: string; onPress: () => void }) {
  const t = useTokens();
  return (
    <Pressable
      testID={`search-recent-term-${term}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 44,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Clock size={16} color={t.textMuted} />
      <Text style={{ fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}>{term}</Text>
    </Pressable>
  );
}

export type AddState = 'idle' | 'adding' | 'added' | 'error';

/** Round quick-add button: primary "+", spinner while adding, solid ok check once added. */
export function AddButton({
  state,
  title,
  onPress,
  disabled,
  testID,
}: {
  state: AddState;
  title: string;
  onPress: () => void;
  disabled?: boolean | undefined;
  testID: string;
}) {
  const t = useTokens();
  const added = state === 'added';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={added ? `${title} is in your library` : `Add ${title}`}
      accessibilityState={{ disabled: !!disabled || state === 'adding' }}
      disabled={disabled || state === 'adding'}
      onPress={onPress}
      hitSlop={6}
      style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: added ? t.ok : t.primary,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {state === 'adding' ? (
        <Spinner color={t.primaryFg} />
      ) : added ? (
        <Check size={16} color={t.statusFg} strokeWidth={2.6} />
      ) : state === 'error' ? (
        <RotateCcw size={16} color={t.primaryFg} />
      ) : (
        <Plus size={18} color={t.primaryFg} strokeWidth={2.5} />
      )}
    </Pressable>
  );
}
