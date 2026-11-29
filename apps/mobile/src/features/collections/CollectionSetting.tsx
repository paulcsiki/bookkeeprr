import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check, ChevronRight, Library, Plus, X } from 'lucide-react-native';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import { AdaptiveSheet, Button, Skeleton, TextField, toast } from '@/components/kit';
import type { SeriesDetail } from '@/api/schemas';
import type { BookSeriesContentTypeValue } from '@/api/schemas/book-series';
import {
  useAssignToBookSeries,
  useBookSeriesList,
  useCreateBookSeries,
  useRemoveFromBookSeries,
  useTitleCollection,
  type TitleCollection,
} from '@/api/hooks/useBookSeries';
import { useOnlineGate } from '@/features/system/online';
import { useIsAdmin, Hint } from '@/features/series/parts';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import {
  ADMIN_ONLY,
  collectionErrorMessage,
  collectionTypeOf,
  isForbidden,
  parsePosition,
} from './model';

/** The Settings row's value: "<name> · Book <n>", or "None". */
export function collectionRowValue(c: TitleCollection | null): string {
  if (!c) return 'None';
  return c.position != null ? `${c.name} · Book ${c.position}` : c.name;
}

/**
 * Report a failed write: a 403 is a toast (members never get here, but a role
 * change mid-session can), anything else an inline error. Never signs out.
 */
export function reportWriteError(
  err: unknown,
  fallback: string,
  setError: (m: string | null) => void,
) {
  if (isForbidden(err)) {
    toast({ message: ADMIN_ONLY, tone: 'err' });
    setError(null);
    return;
  }
  setError(collectionErrorMessage(err, fallback));
}

/**
 * The Settings tab's Collection row (Organization section), ebooks and
 * audiobooks only, admins only: shows the title's collection and opens the
 * collection sheet to assign, move, set the position, create, or remove.
 * testIDs: `collection-row`, `collection-sheet`.
 */
export function CollectionSetting({ s }: { s: SeriesDetail }) {
  const t = useTokens();
  const admin = useIsAdmin();
  const ct = collectionTypeOf(s.contentType);
  const { collection, isLoading } = useTitleCollection(s.id, s.bookSeries, ct !== null && admin);
  const [open, setOpen] = useState(false);
  if (!ct || !admin) return null;
  const value = isLoading ? '…' : collectionRowValue(collection);
  return (
    <>
      <Pressable
        testID="collection-row"
        accessibilityRole="button"
        accessibilityLabel={`Collection: ${value}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          marginTop: 12,
          minHeight: 56,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 14,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.surface,
        })}
      >
        <Library size={18} color={t.textMuted} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.textMuted }}>
            Collection
          </Text>
          <Text
            testID="collection-row-value"
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}
          >
            {value}
          </Text>
        </View>
        <ChevronRight size={16} color={t.textMuted} />
      </Pressable>
      <CollectionSheet
        open={open}
        onClose={() => setOpen(false)}
        seriesId={s.id}
        contentType={ct}
        current={collection}
      />
    </>
  );
}

/**
 * Pick the title's collection: same-type collections with mono member counts
 * (the current one checked), a Position field, New collection, and Remove.
 * Choosing another collection moves the title (the server reports where from).
 */
export function CollectionSheet({
  open,
  onClose,
  seriesId,
  contentType,
  current,
}: {
  open: boolean;
  onClose: () => void;
  seriesId: number;
  contentType: BookSeriesContentTypeValue;
  current: TitleCollection | null;
}) {
  const landscape = usePhoneLandscape();
  const t = useTokens();
  const { isTablet } = useLayout();
  const { gate } = useOnlineGate();
  const list = useBookSeriesList(contentType, open);
  const assign = useAssignToBookSeries();
  const create = useCreateBookSeries();
  const remove = useRemoveFromBookSeries();
  const [position, setPosition] = useState('');
  // The field is seeded with the current collection's position; that number
  // means nothing in another collection, so a move sends it only if typed.
  const [posTouched, setPosTouched] = useState(false);
  const [newName, setNewName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = assign.isPending || create.isPending || remove.isPending;

  // Fresh form each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setPosition(current?.position != null ? String(current.position) : '');
    setPosTouched(false);
    setNewName(null);
    setError(null);
  }, [open, current?.position]);

  // Results ride the mutateAsync promise: per-call mutate callbacks are
  // skipped once this sheet unmounts, and a title the user left mid-write
  // still deserves its outcome. Gone, an inline error becomes a toast.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const sayError = (message: string | null) => {
    if (mountedRef.current) setError(message);
    else if (message) toast({ message, tone: 'err' });
  };

  const rows = list.data?.bookSeries ?? [];
  const nameOf = (id: number) => rows.find((r) => r.id === id)?.name;
  const pos = parsePosition(position);
  const posError = pos === 'invalid' ? 'Use a number, like 3 or 2.5.' : undefined;
  const posChanged = (pos === 'invalid' ? undefined : pos) !== (current?.position ?? null);

  const assignTo = (
    bookSeriesId: number,
    name: string,
    verb: 'Added to' | 'Created',
    onFail?: (err: unknown) => void,
  ) => {
    if (pos === 'invalid') return;
    setError(null);
    const position = bookSeriesId === current?.id || posTouched ? pos : null;
    assign.mutateAsync({ bookSeriesId, seriesId, position }).then(
      (res) => {
        const from = res.moved
          .map(
            (m) =>
              nameOf(m.fromBookSeriesId) ??
              (current?.id === m.fromBookSeriesId ? current.name : null),
          )
          .find((n): n is string => !!n);
        toast({
          message: from
            ? `Moved from ${from}`
            : current?.id === bookSeriesId
              ? 'Position saved'
              : `${verb} ${name}`,
          tone: 'ok',
        });
        onClose();
      },
      (err: unknown) =>
        onFail ? onFail(err) : reportWriteError(err, 'Couldn’t change the collection.', sayError),
    );
  };

  const choose = gate((id: number, name: string) => {
    if (id === current?.id && !posChanged) {
      onClose();
      return;
    }
    assignTo(id, name, 'Added to');
  });

  const createAndAssign = gate(() => {
    const name = (newName ?? '').trim();
    if (!name || pos === 'invalid') return;
    setError(null);
    create.mutateAsync({ name, contentType }).then(
      // If the assign then fails, keep the new (empty) collection and say so
      // plainly: deleting it back could remove a collection the server did
      // fill when only the reply was lost. It now sits in the list to pick.
      (bs) =>
        assignTo(bs.id, bs.name, 'Created', (err) => {
          setNewName(null);
          if (isForbidden(err)) {
            reportWriteError(err, '', sayError);
            return;
          }
          sayError(
            `Created ${bs.name}, but couldn’t add this title to it. Pick it in the list to try again.`,
          );
        }),
      (err: unknown) => reportWriteError(err, 'Couldn’t create the collection.', sayError),
    );
  });

  const removeFrom = gate(() => {
    if (!current) return;
    setError(null);
    remove.mutate(
      { bookSeriesId: current.id, seriesId },
      {
        onSuccess: () => {
          toast({ message: `Removed from ${current.name}`, tone: 'ok' });
          onClose();
        },
        onError: (err) =>
          reportWriteError(err, 'Couldn’t remove it from the collection.', setError),
      },
    );
  });

  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Collection"
      title="Collection"
      sub={
        contentType === 'audiobook'
          ? 'Group this audiobook with the rest of its saga.'
          : 'Group this book with the rest of its saga.'
      }
      avoidKeyboard
      testID="collection-sheet"
    >
      <View style={{ paddingHorizontal: isTablet ? 0 : 20, paddingBottom: 12, gap: 12 }}>
        <ScrollView style={{ maxHeight: landscape ? 120 : 300 }} nestedScrollEnabled>
          {list.isLoading ? (
            <View testID="collection-sheet-loading" style={{ gap: 10 }}>
              <Skeleton height={44} />
              <Skeleton height={44} />
              <Skeleton height={44} />
            </View>
          ) : rows.length === 0 ? (
            <View testID="collection-sheet-empty" style={{ paddingVertical: 12 }}>
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
                No collections yet
              </Text>
              <Hint>Create one below to start a saga.</Hint>
            </View>
          ) : (
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel="Collections"
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surface,
                overflow: 'hidden',
              }}
            >
              {rows.map((r, i) => {
                const on = r.id === current?.id;
                return (
                  <Pressable
                    key={r.id}
                    testID={`collection-option-${r.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on, disabled: busy }}
                    accessibilityLabel={`${r.name}, ${r.memberCount} titles`}
                    disabled={busy}
                    onPress={() => choose(r.id, r.name)}
                    style={({ pressed }) => ({
                      minHeight: 48,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingHorizontal: 14,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: t.border,
                      backgroundColor: pressed ? t.hover : TRANSPARENT,
                    })}
                  >
                    <Text
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        fontFamily: fonts.sans.regular,
                        fontSize: 15,
                        color: t.text,
                      }}
                    >
                      {r.name}
                    </Text>
                    <Text
                      style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
                    >
                      {String(r.memberCount)}
                    </Text>
                    <View style={{ width: 18, alignItems: 'center' }}>
                      {on ? <Check size={16} color={t.primary} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>

        <TextField
          testID="collection-position"
          label="Position"
          value={position}
          onChangeText={(v) => {
            setPosition(v);
            setPosTouched(true);
          }}
          keyboardType="decimal-pad"
          placeholder="None"
          mono
          error={posError}
          helper={
            current
              ? 'Where this title sits in reading order. Moving to another collection starts without one unless you type it.'
              : 'Where this title sits in reading order.'
          }
        />
        {current && posChanged && pos !== 'invalid' ? (
          <Button
            testID="collection-position-save"
            label="Save position"
            variant="secondary"
            loading={assign.isPending}
            onPress={() => choose(current.id, current.name)}
          />
        ) : null}

        {newName === null ? (
          <Pressable
            testID="collection-new"
            accessibilityRole="button"
            onPress={() => setNewName('')}
            style={({ pressed }) => ({
              minHeight: 48,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 4,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Plus size={18} color={t.primary} />
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.primary }}>
              New collection…
            </Text>
          </Pressable>
        ) : (
          <View style={{ gap: 8 }}>
            <TextField
              testID="collection-new-name"
              label="New collection"
              value={newName}
              onChangeText={setNewName}
              placeholder="Name"
              autoCapitalize="words"
              maxLength={200}
              returnKeyType="done"
              onSubmitEditing={createAndAssign}
            />
            <Button
              testID="collection-new-create"
              label={current ? 'Create and move here' : 'Create and add'}
              disabled={(newName ?? '').trim() === '' || pos === 'invalid'}
              loading={create.isPending}
              onPress={createAndAssign}
            />
          </View>
        )}

        {error ? (
          <Text
            testID="collection-sheet-error"
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}

        {current ? (
          <Pressable
            testID="collection-remove"
            accessibilityRole="button"
            disabled={busy}
            onPress={removeFrom}
            style={({ pressed }) => ({
              minHeight: 48,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 4,
              opacity: pressed || busy ? 0.6 : 1,
            })}
          >
            <X size={18} color={t.err} />
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.err }}>
              Remove from collection
            </Text>
          </Pressable>
        ) : null}
      </View>
    </AdaptiveSheet>
  );
}
