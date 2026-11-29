/**
 * Parts of the discover detail sheet. Mirrors the web detail-parts: the
 * count strip, credits, status line, genre chips and the clamped synopsis.
 * Content-type aware: stats and credits wording differ per type.
 */
import { count } from '@bookkeeprr/logic';
import { useState } from 'react';
import {
  Pressable,
  Text,
  View,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
} from 'react-native';
import { BookOpen, Layers3 } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';

export type DetailCounts = {
  totalChapters?: number | null | undefined;
  totalVolumes?: number | null | undefined;
  totalIssues?: number | null | undefined;
};

export type DetailStat = { icon: LucideIcon; value: number; label: string; unit: string };

/** Count stats shown in the strip for a content type; null values are skipped. */
export function detailStatsFor(contentType: ContentType, detail: DetailCounts): DetailStat[] {
  const out: DetailStat[] = [];
  const push = (
    icon: LucideIcon,
    value: number | null | undefined,
    singular: string,
    plural?: string,
  ): void => {
    if (value == null) return;
    const label = count(value, singular, plural);
    out.push({ icon, value, label, unit: `${singular}s` });
  };
  if (contentType === 'manga' || contentType === 'novel') {
    push(BookOpen, detail.totalChapters, 'chapter');
    push(Layers3, detail.totalVolumes, 'volume');
  } else if (contentType === 'comic') {
    // Suwayomi comics carry a chapter count rather than issues.
    if (detail.totalIssues != null) push(BookOpen, detail.totalIssues, 'issue');
    else push(BookOpen, detail.totalChapters, 'chapter');
  }
  return out;
}

export function DetailStats({
  contentType,
  detail,
}: {
  contentType: ContentType;
  detail: DetailCounts;
}) {
  const t = useTokens();
  const stats = detailStatsFor(contentType, detail);
  if (stats.length === 0) return null;
  // Mock count tiles: `elevated` cards with a mono eyebrow and a display number.
  return (
    <View testID="detail-stats" style={{ flexDirection: 'row', gap: 8 }}>
      {stats.map((s) => (
        <View
          key={s.label}
          accessible
          accessibilityLabel={s.label}
          style={{ flex: 1, borderRadius: 16, padding: 12, backgroundColor: t.elevated }}
        >
          <Text
            style={{
              fontFamily: fonts.mono.regular,
              fontSize: 10,
              letterSpacing: 1.4,
              textTransform: 'uppercase',
              color: t.textMuted,
            }}
          >
            {s.unit}
          </Text>
          <Text
            style={{
              marginTop: 4,
              fontFamily: fonts.display.semibold,
              fontSize: 20,
              color: t.text,
            }}
          >
            {String(s.value)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Credits: staff with roles when present, otherwise the author (and narrators). */
export function CreditsLine({
  contentType,
  staff,
  author,
  narrators,
}: {
  contentType: ContentType;
  staff?: { name: string; role: string }[] | undefined;
  author?: string | null | undefined;
  narrators?: string[] | undefined;
}) {
  const t = useTokens();
  const parts: string[] = [];
  if (staff && staff.length > 0) {
    parts.push(staff.map((s) => `${s.name} (${s.role})`).join(' - '));
  } else if (author) {
    const prose = contentType === 'novel' || contentType === 'ebook' || contentType === 'audio';
    parts.push(prose ? `by ${author}` : author);
  }
  if (narrators && narrators.length > 0) parts.push(`narrated by ${narrators.join(', ')}`);
  if (parts.length === 0) return null;
  return (
    <Text
      testID="detail-credits"
      style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted, lineHeight: 17 }}
    >
      {parts.join(' - ')}
    </Text>
  );
}

/** "2020 - RELEASING" in mono. `status` may be a raw key or a readable label. */
export function StatusLine({
  year,
  status,
}: {
  year?: number | null | undefined;
  status?: string | null | undefined;
}) {
  const t = useTokens();
  const parts: string[] = [];
  if (year != null) parts.push(String(year));
  if (status) parts.push(status.replace(/_/g, ' ').toUpperCase());
  if (parts.length === 0) return null;
  return (
    <Text
      testID="detail-status"
      style={{
        fontFamily: fonts.mono.regular,
        fontSize: 10.5,
        letterSpacing: 0.4,
        color: t.textMuted,
      }}
    >
      {parts.join(' - ')}
    </Text>
  );
}

const MAX_CHIPS = 6;

export function GenreChips({ genres }: { genres: string[] }) {
  const t = useTokens();
  if (genres.length === 0) return null;
  const shown = genres.slice(0, MAX_CHIPS);
  const extra = genres.length - shown.length;
  const chip = {
    borderRadius: 999,
    backgroundColor: t.elevated2,
    paddingHorizontal: 10,
    paddingVertical: 4,
  } as const;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {shown.map((g) => (
        <View key={g} testID="genre-chip" style={chip}>
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.text }}>{g}</Text>
        </View>
      ))}
      {extra > 0 ? (
        <View testID="genre-chip-more" style={chip}>
          <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
            {`+${extra}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const CLAMP_LINES = 5;

/**
 * Synopsis clamped to a few lines, with a toggle only when the text overflows.
 * Overflow is measured on a hidden unclamped copy: a clamped Text does not
 * report its full line count consistently across platforms.
 */
export function ClampedSynopsis({ text }: { text: string }) {
  const t = useTokens();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const style = {
    fontFamily: fonts.sans.regular,
    fontSize: 14.5,
    color: t.text,
    lineHeight: 22,
  } as const;
  return (
    <View>
      <Text
        testID="synopsis-text"
        style={style}
        {...(expanded ? {} : { numberOfLines: CLAMP_LINES })}
      >
        {text}
      </Text>
      <Text
        testID="synopsis-measure"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={[style, { position: 'absolute', left: 0, right: 0, opacity: 0 }]}
        onTextLayout={(e: NativeSyntheticEvent<TextLayoutEventData>) =>
          setOverflows(e.nativeEvent.lines.length > CLAMP_LINES)
        }
      >
        {text}
      </Text>
      {overflows ? (
        <Pressable
          testID="synopsis-toggle"
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((v) => !v)}
          hitSlop={6}
          style={{ minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' }}
        >
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
            {expanded ? 'Show less' : 'Read more'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
