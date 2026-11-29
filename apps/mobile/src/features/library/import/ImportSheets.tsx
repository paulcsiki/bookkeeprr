import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { AdaptiveSheet, Cover, TextField } from '@/components/kit';
import { useImportMatchSearch } from '@/api/hooks';
import type { ImportCandidate, ImportContentType, ImportMatchedItem } from '@/api/schemas';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { mergeCandidates, SOURCE_SHORT } from './model';

/** Height cap of the scrolling lists inside sheets (phone sheets do not scroll themselves). */
const LIST_MAX = 360;

export function PickRow({
  label,
  sub,
  on,
  onPress,
  testID,
}: {
  label: string;
  sub?: string | undefined;
  on: boolean;
  onPress: () => void;
  testID: string;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 52,
        paddingHorizontal: 12,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.regular, fontSize: 15.5, color: t.text }}
        >
          {label}
        </Text>
        {sub ? (
          <Text numberOfLines={1} style={[text.rowSub, { color: t.textMuted }]}>
            {sub}
          </Text>
        ) : null}
      </View>
      {on ? <Check size={18} color={t.primary} /> : null}
    </Pressable>
  );
}

/** A sheet that picks one of a short list of options. */
export function PickSheet<V extends string | number | null>({
  open,
  onClose,
  title,
  sub,
  options,
  value,
  onPick,
  testID,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: string | undefined;
  options: { value: V; label: string; sub?: string }[];
  value: V | undefined;
  onPick: (v: V) => void;
  testID: string;
}) {
  return (
    <AdaptiveSheet
      selfScrolling
      open={open}
      onClose={onClose}
      label={title}
      title={title}
      sub={sub}
      testID={testID}
    >
      <ScrollView style={{ maxHeight: LIST_MAX }} contentContainerStyle={{ paddingBottom: 20 }}>
        <View style={{ paddingHorizontal: 12 }}>
          {options.map((o) => (
            <PickRow
              key={String(o.value)}
              testID={`${testID}-${String(o.value)}`}
              label={o.label}
              sub={o.sub}
              on={o.value === value}
              onPress={() => {
                onPick(o.value);
                onClose();
              }}
            />
          ))}
        </View>
      </ScrollView>
    </AdaptiveSheet>
  );
}

/**
 * Match picker for one row: the scan's best match and alternatives, plus a
 * search (3+ characters) scoped to the row's content type. "Add to <series>"
 * rows have no picker (they adopt into that series).
 */
export function MatchSheet({
  item,
  contentType,
  value,
  onClose,
  onPick,
}: {
  item: ImportMatchedItem | null;
  contentType: ImportContentType;
  value: ImportCandidate | null;
  onClose: () => void;
  onPick: (c: ImportCandidate) => void;
}) {
  const t = useTokens();
  const [q, setQ] = useState('');
  const search = useImportMatchSearch(q, contentType);
  const open = item !== null;
  const list = item ? mergeCandidates(item, search.data) : [];
  const searching = q.trim().length >= 3 && search.isFetching;
  return (
    <AdaptiveSheet
      selfScrolling
      open={open}
      onClose={() => {
        setQ('');
        onClose();
      }}
      label="Choose a match"
      title="Choose a match"
      sub={item?.detectedTitle}
      tall
      avoidKeyboard
      testID="import-match-sheet"
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <TextField
          testID="import-match-search"
          label="Search"
          value={q}
          onChangeText={setQ}
          placeholder="Search for a match"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      <ScrollView
        testID="import-match-list"
        style={{ maxHeight: LIST_MAX }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 20 }}
      >
        {searching ? <ActivityIndicator color={t.textMuted} style={{ margin: 12 }} /> : null}
        {search.isError ? (
          <Text style={[text.rowSub, { color: t.err, paddingHorizontal: 20 }]}>
            Couldn&apos;t search. Try again.
          </Text>
        ) : null}
        {list.length === 0 && !searching ? (
          <Text
            testID="import-match-none"
            style={[text.bodySm, { color: t.textMuted, paddingHorizontal: 20 }]}
          >
            No matches found. Search above.
          </Text>
        ) : null}
        <View style={{ paddingHorizontal: 12 }}>
          {list.map((c) => {
            const on = value?.source === c.source && value.sourceId === c.sourceId;
            return (
              <Pressable
                key={`${c.source}:${c.sourceId}`}
                testID={`import-match-${c.source}-${c.sourceId}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => {
                  onPick(c);
                  setQ('');
                  onClose();
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  minHeight: 64,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                }}
              >
                <View style={{ width: 36 }}>
                  <Cover uri={c.coverUrl} title={c.title} size="sm" radius={4} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}
                  >
                    {c.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                  >
                    {[c.author, c.year, SOURCE_SHORT[c.source] ?? c.source]
                      .filter((x) => x !== null && x !== undefined && x !== '')
                      .join(' · ')}
                  </Text>
                </View>
                {on ? <Check size={18} color={t.primary} /> : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </AdaptiveSheet>
  );
}
