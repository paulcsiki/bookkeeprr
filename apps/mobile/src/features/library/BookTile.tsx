import { View, Text, Pressable } from 'react-native';
import { Library as LibraryIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Cover } from '@/components/Cover';
import { Badge, TypePill } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { SeriesSummary } from '@/api/schemas';
import type { BookSeriesSummary } from '@/api/schemas/book-series';
import { LibraryRowShell } from './ListRow';
import { bookType } from './libraryModel';
import { bookStatus } from './cardStatus';
import { AvailabilityLine, CoverStatusDot } from './StatusChips';

interface Props {
  book: BookSeriesSummary;
  /** Member series visible in this view. */
  members: SeriesSummary[];
  onPress: () => void;
  /** Live download progress per member series id (0-1). */
  liveProgress?: ReadonlyMap<number, number> | undefined;
  /** Narrow grid (phone): the short availability wording. */
  narrow?: boolean | undefined;
  /** Small covers (4 columns): the smaller status chip. */
  compact?: boolean | undefined;
  /** Hidden while exactly one content type is selected. */
  showType?: boolean | undefined;
}

function useBookCover(book: BookSeriesSummary, members: SeriesSummary[]) {
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const lead = members.find((m) => m.coverUrl) ?? members[0];
  return resolveAssetUri(serverUrl, book.coverUrl ?? lead?.coverUrl ?? null);
}

/**
 * Book series card (mock `BookCard`): a stacked cover (two offset sheets
 * behind), type pill, the on-disk dot derived from its members top-right and
 * the "N books" pill; name + one availability line. testID
 * `book-series-row-${id}` (kept for the real-server flows).
 */
export function BookCard({
  book,
  members,
  onPress,
  liveProgress,
  narrow = true,
  compact = false,
  showType = true,
}: Props) {
  const t = useTokens();
  const uri = useBookCover(book, members);
  const type = bookType(book);
  const st = bookStatus(book, members, liveProgress);
  return (
    <Pressable
      testID={`book-series-row-${book.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${book.name}, book series, ${st.long}, ${st.owned} of ${st.total} books`}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <View style={{ aspectRatio: 2 / 3, marginTop: 6, marginRight: 6 }}>
        <View
          style={{
            position: 'absolute',
            top: -6,
            left: 6,
            right: -6,
            bottom: 6,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated2,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: -3,
            left: 3,
            right: -3,
            bottom: 3,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
          }}
        />
        <Cover uri={uri} type={type} title={book.name}>
          {showType ? (
            <View style={{ position: 'absolute', top: 6, left: 6, zIndex: 2 }}>
              <TypePill type={type} size="xs" />
            </View>
          ) : null}
          <View style={{ position: 'absolute', top: 6, right: 6, zIndex: 2 }}>
            <CoverStatusDot
              testID={`book-card-dot-${book.id}`}
              state={st.state}
              size={compact ? 'sm' : 'md'}
            />
          </View>
          <View style={{ position: 'absolute', bottom: 6, left: 6, zIndex: 2 }}>
            <Badge tone="neutral" icon={LibraryIcon}>
              {String(book.memberCount)}
            </Badge>
          </View>
        </Cover>
      </View>
      <Text
        numberOfLines={1}
        style={{ marginTop: 6, fontFamily: fonts.sans.semibold, fontSize: 13.5, color: t.text }}
      >
        {book.name}
      </Text>
      <AvailabilityLine
        testID={`book-card-avail-${book.id}`}
        state={st.state}
        text={narrow ? st.short : st.long}
      />
    </Pressable>
  );
}

/** Book series row in the list view. */
export function BookListRow({ book, members, onPress, liveProgress }: Props) {
  const t = useTokens();
  const uri = useBookCover(book, members);
  const type = bookType(book);
  const st = bookStatus(book, members, liveProgress);
  return (
    <LibraryRowShell
      testID={`book-series-row-${book.id}`}
      label={`Book series ${book.name}`}
      onPress={onPress}
      leading={
        <View style={{ flex: 1 }}>
          <View
            style={{
              position: 'absolute',
              top: -3,
              left: 3,
              right: -3,
              bottom: 3,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated2,
            }}
          />
          <Cover uri={uri} type={type} title={book.name} size="sm" radius={6} />
        </View>
      }
    >
      <Text
        numberOfLines={1}
        style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
      >
        {book.name}
      </Text>
      <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TypePill type={type} size="xs" />
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
          {`Book series · ${book.memberCount} ${book.memberCount === 1 ? 'book' : 'books'}`}
        </Text>
        <CoverStatusDot
          testID={`book-row-dot-${book.id}`}
          state={st.state}
          size="sm"
          label={`${st.long}, ${st.owned} of ${st.total} books`}
        />
      </View>
    </LibraryRowShell>
  );
}
