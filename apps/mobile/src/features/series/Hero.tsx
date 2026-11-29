import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import {
  BookOpen,
  Check,
  Download,
  Eye,
  EyeOff,
  Headphones,
  Play,
  Search,
} from 'lucide-react-native';
import { Cover, InfoChip, TypePill } from '@/components/kit';
import type { SeriesDetail } from '@/api/schemas';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { hueFromString } from '@/theme/color';
import {
  MONITOR_META,
  STATUS_META,
  fileFacts,
  granularityOf,
  kindLabel,
  monitoringOf,
  unitsFor,
  type Holdings,
  type ReadCta,
} from './model';
import { SoftButton } from './parts';

/**
 * Series hero (mock `Hero`): cover + facts, info chips, the Read / Listen card
 * (or "Nothing on disk yet"), then Find missing / Search releases and
 * Download to this phone.
 */
export function Hero({
  s,
  single,
  hold,
  cta,
  hydrating,
  onRead,
  onFind,
  onDownload,
  acquisition,
  onOpenActivity,
  compact,
  variant,
}: {
  s: SeriesDetail;
  single: boolean;
  hold: Holdings;
  cta: ReadCta | null;
  hydrating: boolean;
  onRead: () => void;
  onFind: () => void;
  onDownload: (e: GestureResponderEvent) => void;
  /** Live counts from the acquisition endpoint; drives the "downloading" link. */
  acquisition?: { owned: number; total: number; inFlight: number } | undefined;
  onOpenActivity?: (() => void) | undefined;
  /** Tablet split: no horizontal gutter (the pane pads). */
  compact?: boolean | undefined;
  /**
   * Tablet identity block: `column` (landscape sidebar: a 176 cover above the
   * text) or `row` (portrait: a 150 cover beside it). Chips wrap instead of
   * scrolling. Omitted = the phone hero.
   */
  variant?: 'column' | 'row' | undefined;
}) {
  const t = useTokens();
  const audio = s.contentType === 'audio';
  const st = STATUS_META[s.status ?? ''] ?? null;
  const mon = monitoringOf(s);
  const { format, size } = fileFacts(s);
  const tablet = variant !== undefined;
  const column = variant === 'column';
  const pad = compact || tablet ? 0 : 20;
  const toneColor = st?.tone ? t[st.tone] : t.textMuted;
  const holdingsNoun = granularityOf(s) === 'chapter' ? 'chapters' : unitsFor(s.contentType).many;
  const kind = kindLabel(s, single);
  const inFlight = acquisition?.inFlight ?? 0;

  return (
    <View testID="series-hero">
      <View
        style={{
          flexDirection: column ? 'column' : 'row',
          gap: column ? 0 : tablet ? 24 : 16,
          paddingHorizontal: pad,
        }}
      >
        <View
          style={{
            width: column ? 176 : tablet ? 150 : 118,
            alignSelf: column ? 'center' : undefined,
          }}
        >
          <Cover
            uri={s.coverUrl}
            hue={hueFromString(s.title)}
            title={s.title}
            type={s.contentType}
            radius={12}
          />
        </View>
        <View
          style={{
            flex: column ? undefined : 1,
            minWidth: 0,
            justifyContent: tablet ? 'flex-start' : 'flex-end',
            paddingBottom: 4,
            marginTop: column ? 20 : 0,
          }}
        >
          {/* Fixed-height row: the "Fetching metadata" pill replaces the kind
              label in place, so nothing shifts while the server hydrates. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22 }}>
            <TypePill type={s.contentType} size="xs" />
            {hydrating ? (
              <View
                testID="series-hydration-pill"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  borderRadius: 999,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  backgroundColor: t.primary,
                }}
              >
                <ActivityIndicator
                  size="small"
                  color={t.primaryFg}
                  style={{ width: 12, height: 12 }}
                />
                <Text style={{ fontFamily: fonts.mono.medium, fontSize: 10, color: t.primaryFg }}>
                  Fetching metadata
                </Text>
              </View>
            ) : kind ? (
              <Text
                testID="series-kind"
                style={{
                  fontFamily: fonts.mono.regular,
                  fontSize: 11,
                  // A single item's fact ("16 h 10 min") reads in normal case;
                  // a series kind label ("19 VOLUMES") is an uppercase eyebrow.
                  ...(single ? {} : { letterSpacing: 1.3, textTransform: 'uppercase' as const }),
                  color: t.textMuted,
                }}
              >
                {kind}
              </Text>
            ) : null}
          </View>
          <Text
            accessibilityRole="header"
            numberOfLines={3}
            style={{
              marginTop: 8,
              fontFamily: fonts.display.semibold,
              fontSize: tablet ? 30 : 24,
              lineHeight: tablet ? 32 : 26.5,
              letterSpacing: tablet ? -0.6 : -0.48,
              color: t.text,
            }}
          >
            {s.title}
          </Text>
          {s.titleNative && s.titleNative !== s.title ? (
            <Text
              numberOfLines={1}
              style={{
                marginTop: 4,
                fontSize: 13,
                fontFamily: fonts.sans.regular,
                color: t.textMuted,
              }}
            >
              {s.titleNative}
            </Text>
          ) : null}
          {s.author ? (
            <Text
              numberOfLines={2}
              style={{ marginTop: 6, fontSize: 14, fontFamily: fonts.sans.regular, color: t.text }}
            >
              {s.author}
              {audio && s.narrator ? (
                <Text style={{ color: t.textMuted }}>{` · read by ${s.narrator}`}</Text>
              ) : null}
            </Text>
          ) : null}
        </View>
      </View>

      {(() => {
        const chipNodes = (
          <>
            {st ? (
              <InfoChip dot={toneColor} testID="series-status-chip">
                {st.label}
              </InfoChip>
            ) : null}
            <InfoChip icon={mon === 'none' ? EyeOff : Eye} testID="series-monitoring-chip">
              {mon === 'none'
                ? 'Not monitored'
                : `Monitoring: ${MONITOR_META[mon].label.toLowerCase()}`}
            </InfoChip>
            {!single ? (
              <InfoChip icon={Check} testID="series-ondisk-chip">
                <Text
                  testID="series-acq-count"
                  style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}
                >
                  <Text
                    style={{ fontFamily: fonts.mono.regular }}
                  >{`${hold.owned} of ${hold.total}`}</Text>
                  {` ${holdingsNoun} on disk`}
                </Text>
              </InfoChip>
            ) : (
              <InfoChip icon={hold.nothing ? EyeOff : Check} testID="series-status-badge">
                {hold.nothing ? 'Not on disk' : 'On disk'}
              </InfoChip>
            )}
            {inFlight > 0 ? (
              // Inline in the chip row (as on web), so it never changes the hero's
              // height when downloads start or finish.
              <Pressable
                testID="series-acq-downloading"
                accessibilityRole="link"
                accessibilityLabel={`${inFlight} downloading, view in Activity`}
                onPress={onOpenActivity}
                hitSlop={{ top: 4, bottom: 4 }}
                style={{ height: 36, minWidth: 44, justifyContent: 'center', paddingHorizontal: 4 }}
              >
                <Text
                  numberOfLines={1}
                  style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.primary }}
                >
                  {`${inFlight} downloading · View in Activity`}
                </Text>
              </Pressable>
            ) : null}
            {format || size ? (
              <InfoChip>
                <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}>
                  {[format, size].filter(Boolean).join(' · ')}
                </Text>
              </InfoChip>
            ) : null}
          </>
        );
        // Wraps on every class (the foldable design wraps the cover-screen chips): a
        // sideways strip cut the on-disk chip at the screen edge.
        return (
          <View
            testID="series-chips"
            style={{
              marginTop: 16,
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: tablet ? 0 : pad,
            }}
          >
            {chipNodes}
          </View>
        );
      })()}

      <View style={{ marginTop: 16, paddingHorizontal: pad }}>
        {hold.nothing || !cta ? (
          <View
            testID="series-nothing-on-disk"
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: t.border,
              padding: 16,
            }}
          >
            <Text
              style={{
                textAlign: 'center',
                fontFamily: fonts.sans.regular,
                fontSize: 14,
                color: t.textMuted,
              }}
            >
              Nothing on disk yet. Search for a release to get started.
            </Text>
          </View>
        ) : (
          <Pressable
            testID="btn-primary-action"
            accessibilityRole="button"
            // The detail names what opens ("Vol. 3", "Ch. 12", "40%").
            accessibilityLabel={cta.detail ? `${cta.label}, ${cta.detail}` : cta.label}
            onPress={onRead}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              borderRadius: 16,
              padding: 12,
              paddingRight: 16,
              backgroundColor: t.primary,
              opacity: pressed ? 0.92 : 1,
            })}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.scrim,
              }}
            >
              {audio ? (
                <Headphones size={20} color={t.primaryFg} />
              ) : (
                <BookOpen size={20} color={t.primaryFg} />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.primaryFg }}>
                {cta.label}
              </Text>
              {cta.detail ? (
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.primaryFg,
                    opacity: 0.85,
                  }}
                >
                  {cta.detail}
                </Text>
              ) : null}
              {cta.pct != null ? (
                <View
                  style={{
                    marginTop: 6,
                    height: 4,
                    borderRadius: 2,
                    overflow: 'hidden',
                    backgroundColor: t.scrim,
                  }}
                >
                  <View
                    style={{
                      width: `${cta.pct}%`,
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: t.primaryFg,
                    }}
                  />
                </View>
              ) : null}
            </View>
            <Play size={20} color={t.primaryFg} fill={t.primaryFg} />
          </Pressable>
        )}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          {hold.missing > 0 || hold.nothing ? (
            <SoftButton
              testID="btn-interactive-search"
              icon={Search}
              label={hold.nothing ? 'Search releases' : `Find missing (${hold.missing})`}
              onPress={onFind}
            />
          ) : null}
          {!hold.nothing ? (
            <SoftButton
              testID="btn-download-phone"
              icon={Download}
              label={single ? 'Download' : 'Download all'}
              onPress={onDownload}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}
