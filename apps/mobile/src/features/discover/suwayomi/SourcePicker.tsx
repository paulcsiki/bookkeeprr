import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check, Layers } from 'lucide-react-native';
import {
  Badge,
  Chip,
  Sheet,
  SheetHeader,
  TabletPopover,
  TextField,
  type Rect,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { SuwayomiDiscoverSource } from '@/api/hooks/useDiscoverSources';
import { sourceLangs, sourceSections } from './model';

function Row({
  id,
  name,
  lang,
  nsfw,
  on,
  first,
  icon,
  sub,
  onPress,
}: {
  id: string;
  name: string;
  lang?: string | undefined;
  nsfw?: boolean | undefined;
  on: boolean;
  first: boolean;
  icon?: boolean | undefined;
  sub?: string | undefined;
  onPress: () => void;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={`suwayomi-source-${id}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={lang ? `${name}, ${lang}` : name}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 52,
        paddingHorizontal: 14,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: t.border,
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      {icon ? <Layers size={16} color={t.textMuted} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}
          >
            {name}
          </Text>
          {lang ? (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
              {lang.toUpperCase()}
            </Text>
          ) : null}
          {nsfw ? <Badge tone="err">NSFW</Badge> : null}
        </View>
        {sub ? (
          <Text
            style={{
              marginTop: 2,
              fontFamily: fonts.sans.regular,
              fontSize: 12.5,
              color: t.textMuted,
            }}
          >
            {sub}
          </Text>
        ) : null}
      </View>
      {on ? <Check size={18} color={t.primary} /> : null}
    </Pressable>
  );
}

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  const t = useTokens();
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: fonts.mono.regular,
            fontSize: 11,
            letterSpacing: 1.4,
            textTransform: 'uppercase',
            color: t.textMuted,
          }}
        >
          {title}
        </Text>
      ) : null}
      <View
        style={{
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.elevated,
          overflow: 'hidden',
        }}
      >
        {children}
      </View>
    </View>
  );
}

/**
 * Suwayomi source list (web SuwayomiSourcePicker): a name filter, language
 * chips, "All preferred sources" (search scope; browse needs one source),
 * then "Preferred" in their saved order and "Other sources" by name, each
 * with its mono language and a solid NSFW badge. Picking calls `onPick`.
 * testIDs: `suwayomi-source-all`, `suwayomi-source-<id>`, `suwayomi-lang-<lang>`.
 */
export function SourcePickerList({
  sources,
  value,
  onPick,
  maxHeight,
}: {
  sources: readonly SuwayomiDiscoverSource[];
  value: string | null;
  onPick: (sourceId: string | null) => void;
  maxHeight?: number | undefined;
}) {
  const t = useTokens();
  const [text, setText] = useState('');
  const [lang, setLang] = useState<string | null>(null);
  const langs = useMemo(() => sourceLangs(sources), [sources]);
  const { preferred, other } = sourceSections(sources, text, lang);
  const filtering = text.trim() !== '' || lang !== null;
  return (
    <ScrollView
      style={maxHeight ? { maxHeight } : { flexShrink: 1 }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 14 }}
    >
      {sources.length > 6 ? (
        <TextField
          testID="suwayomi-source-filter"
          label="Find a source"
          value={text}
          onChangeText={setText}
          placeholder="Source name"
          autoCapitalize="none"
          autoCorrect={false}
        />
      ) : null}
      {langs.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Chip testID="suwayomi-lang-all" active={lang === null} onPress={() => setLang(null)}>
              All languages
            </Chip>
            {langs.map((l) => (
              <Chip
                key={l}
                testID={`suwayomi-lang-${l}`}
                active={lang === l}
                fontFamily={fonts.mono.medium}
                onPress={() => setLang(lang === l ? null : l)}
              >
                {l.toUpperCase()}
              </Chip>
            ))}
          </View>
        </ScrollView>
      ) : null}
      {filtering ? null : (
        <Group>
          <Row
            id="all"
            name="All preferred sources"
            sub="Search only. Browsing needs one source."
            icon
            on={value === null}
            first
            onPress={() => onPick(null)}
          />
        </Group>
      )}
      {preferred.length > 0 ? (
        <Group title="Preferred">
          {preferred.map((s, i) => (
            <Row
              key={s.id}
              id={s.id}
              name={s.displayName}
              lang={s.lang}
              nsfw={s.isNsfw}
              on={value === s.id}
              first={i === 0}
              onPress={() => onPick(s.id)}
            />
          ))}
        </Group>
      ) : null}
      {other.length > 0 ? (
        <Group title={preferred.length > 0 ? 'Other sources' : 'Sources'}>
          {other.map((s, i) => (
            <Row
              key={s.id}
              id={s.id}
              name={s.displayName}
              lang={s.lang}
              nsfw={s.isNsfw}
              on={value === s.id}
              first={i === 0}
              onPress={() => onPick(s.id)}
            />
          ))}
        </Group>
      ) : null}
      {preferred.length === 0 && other.length === 0 ? (
        <Text
          testID="suwayomi-source-none"
          style={{
            paddingVertical: 16,
            textAlign: 'center',
            fontFamily: fonts.sans.regular,
            fontSize: 14,
            color: t.textMuted,
          }}
        >
          {sources.length === 0 ? 'No sources installed in Suwayomi.' : 'No source matches.'}
        </Text>
      ) : null}
    </ScrollView>
  );
}

/**
 * The source picker: a bottom sheet on phones (and folded foldables), a
 * popover under the source pill (`anchor`) on tablets. testID
 * `suwayomi-source-sheet`. Picking closes it.
 */
export function SourcePicker({
  open,
  onClose,
  sources,
  value,
  onPick,
  tablet,
  anchor,
}: {
  open: boolean;
  onClose: () => void;
  sources: readonly SuwayomiDiscoverSource[];
  value: string | null;
  onPick: (sourceId: string | null) => void;
  tablet: boolean;
  anchor?: Rect | null | undefined;
}) {
  const pick = (id: string | null) => {
    onPick(id);
    onClose();
  };
  if (tablet) {
    return (
      <TabletPopover
        open={open}
        onClose={onClose}
        label="Suwayomi source"
        anchor={anchor}
        width={380}
        testID="suwayomi-source-sheet"
      >
        <View style={{ paddingTop: 16 }}>
          <SourcePickerList sources={sources} value={value} onPick={pick} maxHeight={520} />
        </View>
      </TabletPopover>
    );
  }
  return (
    <Sheet
      selfScrolling
      open={open}
      onClose={onClose}
      label="Suwayomi source"
      tall
      avoidKeyboard
      testID="suwayomi-source-sheet"
    >
      <SheetHeader title="Suwayomi source" onClose={onClose} />
      <SourcePickerList sources={sources} value={value} onPick={pick} />
    </Sheet>
  );
}
