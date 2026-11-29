import { useContext } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { ChevronRight, ExternalLink, Plus } from 'lucide-react-native';
import { Badge, Button, Cover, TypePill } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useLayout } from '@/responsive/useLayout';
import type { ContentType } from '@/api/schemas';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import { useSuwayomiManga } from '@/api/hooks/useSuwayomi';
import { useOnlineGate } from '@/features/system/online';
import { toast } from '@/state/toastStore';
import { ClampedSynopsis, GenreChips } from '@/screens/discover/detailParts';
import { useDiscoverAdd } from '../useDiscoverAdd';
import { matchParams, suwayomiFacts, suwayomiStatusLabel } from './model';
import { suwayomiMatchOpener } from './navigate';
import { isForbidden, suwayomiErrorMessage } from './parts';

/**
 * Detail of a Suwayomi result (web DiscoverDetailDialog's Suwayomi branch):
 * proxied cover, title, author, the facts line `Source · LANG · N chapters`,
 * status, genres and synopsis from `GET /api/suwayomi/manga/{mangaId}`. The
 * primary button is "Add", which opens the match step; there is no quick add.
 * testIDs: `discover-suwayomi-facts`, `discover-suwayomi-detail-error`,
 * `discover-detail-add`, `btn-open-in-library`.
 */
export function SuwayomiDetailBody({
  result,
  type,
  onClose,
  onOpenSeries,
}: {
  result: DiscoverResultItem;
  /** The Discover type the result was found under (seeds the match step). */
  type: ContentType;
  onClose: () => void;
  onOpenSeries: (seriesId: number) => void;
}) {
  const t = useTokens();
  const tablet = useLayout().isTablet;
  const nav = useContext(NavigationContext);
  const { gate } = useOnlineGate();
  const s = result.suwayomi!;
  const detailQ = useSuwayomiManga(s.mangaId);
  const d = detailQ.data;
  const { stateOf, seriesIdOf } = useDiscoverAdd();
  const libSeriesId = result.inLibSeriesId ?? seriesIdOf(result);
  const inLib = stateOf(result) === 'added' && libSeriesId != null;

  const author = d?.author ?? result.author;
  const status = suwayomiStatusLabel(d?.status ?? s.status);
  const genres = d?.genres ?? s.genres;
  const description = (d?.description ?? result.description ?? '').trim();
  // The link comes from the Suwayomi extension: open web pages only, never
  // another scheme (intent:, file:, app links) a hostile source could hand back.
  const link = s.realUrl && /^https?:\/\//i.test(s.realUrl) ? s.realUrl : null;

  const add = gate(() => {
    const params = matchParams(result, type, d);
    const open = suwayomiMatchOpener(nav);
    if (!params || !open) return;
    onClose();
    open(params);
  });

  const body = (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <View style={{ width: tablet ? 120 : 108 }}>
          <Cover uri={result.coverUrl} title={result.title} type={type} radius={12} />
        </View>
        <View style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end', gap: 4 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <TypePill type={type} size="xs" />
            {inLib ? <Badge tone="ok">In library</Badge> : null}
          </View>
          <Text
            numberOfLines={3}
            style={{
              marginTop: 2,
              fontFamily: fonts.display.semibold,
              fontSize: tablet ? 24 : 21,
              lineHeight: tablet ? 28 : 25,
              color: t.text,
            }}
          >
            {result.title}
          </Text>
          {author ? (
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.textMuted }}
            >
              {author}
            </Text>
          ) : null}
          <Text
            testID="discover-suwayomi-facts"
            style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
          >
            {suwayomiFacts(s.sourceName, s.lang, d?.chapterCount)}
          </Text>
          {status ? (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
              {status}
            </Text>
          ) : null}
        </View>
      </View>
      <GenreChips genres={genres} />
      {detailQ.isError ? (
        <Text
          testID="discover-suwayomi-detail-error"
          style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
        >
          {isForbidden(detailQ.error)
            ? 'Only admins can use Suwayomi.'
            : `Couldn't load details from Suwayomi: ${suwayomiErrorMessage(detailQ.error)}`}
        </Text>
      ) : null}
      {description ? (
        <ClampedSynopsis text={description.replace(/<[^>]*>/g, '')} />
      ) : detailQ.isLoading ? (
        <View testID="discover-suwayomi-detail-loading" style={{ gap: 8 }}>
          {[75, 100, 83].map((w) => (
            <View
              key={w}
              style={{ height: 11, borderRadius: 6, backgroundColor: t.elevated2, width: `${w}%` }}
            />
          ))}
        </View>
      ) : null}
      {link ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open on ${s.sourceName}`}
          onPress={() => void Linking.openURL(link)}
          style={{
            alignSelf: 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            height: 36,
            paddingHorizontal: 12,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
          }}
        >
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>
            {s.sourceName}
          </Text>
          <ExternalLink size={14} color={t.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );

  const footer = (
    <View style={{ gap: 8 }}>
      <Text
        style={{
          textAlign: 'center',
          fontFamily: fonts.sans.regular,
          fontSize: 12.5,
          color: t.textMuted,
        }}
      >
        {inLib
          ? 'Already in your library.'
          : 'Pick the metadata match next, then your add options.'}
      </Text>
      {inLib ? (
        <Button
          testID="btn-open-in-library"
          variant="secondary"
          size="lg"
          label="Open in library"
          icon={ChevronRight}
          onPress={() => {
            onClose();
            onOpenSeries(libSeriesId);
          }}
        />
      ) : (
        <Button
          testID="discover-detail-add"
          size="lg"
          label="Add"
          icon={Plus}
          onPress={() => {
            if (!nav) {
              toast({ message: "Can't open the add step from here." });
              return;
            }
            add();
          }}
        />
      )}
    </View>
  );

  if (tablet) {
    return (
      <View style={{ gap: 20 }}>
        {body}
        <View style={{ borderTopWidth: 1, borderTopColor: t.border, paddingTop: 16 }}>
          {footer}
        </View>
      </View>
    );
  }
  return (
    <View style={{ flexShrink: 1 }}>
      <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
        <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20 }}>{body}</View>
      </ScrollView>
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: t.border,
        }}
      >
        {footer}
      </View>
    </View>
  );
}
