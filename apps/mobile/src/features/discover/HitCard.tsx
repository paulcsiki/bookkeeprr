import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CheckCircle2, Plus, RotateCcw } from 'lucide-react-native';
import { Badge, Cover, Spinner, TypePill } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import type { AddState } from '@/state/discoverAddStore';

export type HitCardItem = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  year?: number | null | undefined;
  detail?: string | null | undefined;
  author?: string | null | undefined;
  coverUrl?: string | null | undefined;
  isbn?: string | null | undefined;
};

/** Cover URL of a result: the provider's, else Open Library by ISBN. */
export function hitCoverUri(h: Pick<HitCardItem, 'coverUrl' | 'isbn'>): string | null {
  if (h.coverUrl) return h.coverUrl;
  return h.isbn ? `https://covers.openlibrary.org/b/isbn/${h.isbn}-M.jpg?default=false` : null;
}

/** Mono line under the title: `year · detail` (author when there is no detail). */
export function hitMeta(h: HitCardItem): string {
  return [h.year, metaDetail(h) || h.author].filter((x) => x != null && x !== '').join(' · ');
}

/**
 * The provider's detail line without a leading copy of the year (AniList
 * details read "2022 · RELEASING", which would print the year twice).
 */
export function metaDetail(h: Pick<HitCardItem, 'year' | 'detail'>): string | null {
  if (!h.detail) return null;
  if (h.year == null) return h.detail;
  const y = String(h.year);
  return h.detail.startsWith(y)
    ? h.detail
        .slice(y.length)
        .replace(/^\s*·\s*/, '')
        .trim() || null
    : h.detail;
}

/**
 * Discover result card (mock `HitCard`): 2:3 cover with the type pill, title
 * (2 lines) and a mono `year · detail` line. Not in the library: a round
 * primary "+" quick-adds with the defaults (spinner while adding, red retry
 * after a failure). In the library: a solid "In library" badge. Tapping the
 * cover or title opens the detail sheet.
 * `width` fixes the card width (shelf rails); without it the card fills its
 * container (grids).
 */
export function HitCard({
  h,
  state,
  onOpen,
  onQuick,
  width,
  disabled,
  ids,
}: {
  h: HitCardItem;
  state: AddState;
  onOpen: () => void;
  /** Quick add; omitted, the card has no "+" (Suwayomi titles go through the match step). */
  onQuick?: (() => void) | undefined;
  width?: number | undefined;
  /** Offline: the quick add is unavailable (the gate toasts on press). */
  disabled?: boolean | undefined;
  /** testIDs (defaults: Discover shelves). */
  ids?: { open: string; add: string; inLib: string } | undefined;
}) {
  const t = useTokens();
  const testIDs = ids ?? {
    open: `discover-add-${h.sourceId}`,
    add: `discover-quickadd-${h.sourceId}`,
    inLib: `discover-inlib-${h.sourceId}`,
  };
  const inLib = state === 'added';
  const failed = state === 'error';
  const label = h.year ? `${h.title}, ${h.year}` : h.title;
  return (
    <View style={width ? { width } : { width: '100%' }}>
      <Pressable
        testID={testIDs.open}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onOpen}
        style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
      >
        <Cover uri={hitCoverUri(h)} title={h.title} type={h.contentType} radius={8} />
      </Pressable>
      <View pointerEvents="none" style={{ position: 'absolute', top: 6, left: 6 }}>
        <TypePill type={h.contentType} size="xs" />
      </View>
      <CoverOverlay>
        {inLib ? (
          <View
            testID={testIDs.inLib}
            pointerEvents="none"
            style={{ position: 'absolute', left: 6, bottom: 6 }}
          >
            <Badge tone="ok" icon={CheckCircle2}>
              In library
            </Badge>
          </View>
        ) : onQuick ? (
          <Pressable
            testID={testIDs.add}
            accessibilityRole="button"
            accessibilityLabel={
              failed ? `Retry adding ${h.title}` : `Add ${h.title} with your defaults`
            }
            accessibilityState={{
              disabled: state === 'adding' || !!disabled,
              busy: state === 'adding',
            }}
            disabled={state === 'adding'}
            onPress={onQuick}
            hitSlop={4}
            style={({ pressed }) => ({
              position: 'absolute',
              right: 6,
              bottom: 6,
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: failed ? t.err : t.primary,
              opacity: disabled ? 0.45 : 1,
              transform: [{ scale: pressed ? 0.95 : 1 }],
              shadowColor: t.coverBase,
              shadowOpacity: 0.4,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 4 },
              elevation: 4,
            })}
          >
            {state === 'adding' ? (
              <Spinner color={t.primaryFg} />
            ) : failed ? (
              <RotateCcw size={16} color={t.statusFg} />
            ) : (
              <Plus size={18} color={t.primaryFg} strokeWidth={2.5} />
            )}
          </Pressable>
        ) : null}
      </CoverOverlay>
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        onPress={onOpen}
        style={{ marginTop: 6 }}
      >
        <Text
          numberOfLines={2}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 13, lineHeight: 17, color: t.text }}
        >
          {h.title}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            marginTop: 2,
            fontFamily: fonts.mono.regular,
            fontSize: 10.5,
            color: t.textMuted,
          }}
        >
          {hitMeta(h)}
        </Text>
      </Pressable>
    </View>
  );
}

/** Absolutely positioned box over the 2:3 cover (same box as the cover). */
function CoverOverlay({ children }: { children: ReactNode }) {
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 2 / 3 }}
    >
      {children}
    </View>
  );
}
