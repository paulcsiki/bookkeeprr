import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { RotateCcw } from 'lucide-react-native';
import { NAMING_DEFAULTS_BY_TYPE, type NamingKey } from '@bookkeeprr/logic';
import {
  AdaptiveSheet,
  Button,
  Card,
  Eyebrow,
  Lead,
  SaveBar,
  toast,
  TYPE_PLURAL,
  typeColor,
  useDirty,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import { useMe, useNamingTemplates, useSaveNaming, useStorage } from '@/api/hooks';
import { misplacedFilesOf, type NamingTemplates } from '@/api/schemas';
import { promptRenameFiles } from '@/features/library/renamePrompt';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import {
  DEFAULT_ROOT,
  SERVER_TYPES,
  toKitType,
  type ServerType,
} from '@/features/settings/library/typeMap';
import { previewFor } from '@/features/settings/naming/preview';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

const TOKENS = [
  '{group_path}',
  '{series_title}',
  '{series_year}',
  '{author}',
  '{publisher}',
  '{group}',
  '{language}',
  '{volume:00}',
  '{chapter:000}',
  '{chapter_range}',
  '{ext}',
];

// The templates each content type edits, with their labels. Books are one file
// per volume, so ebooks and audiobooks have a folder and a file only; the
// other templates keep their stored value.
function rowsFor(type: ServerType): [NamingKey, string][] {
  if (type === 'ebook') {
    return [
      ['series_folder', 'Book folder'],
      ['volume', 'Book file'],
    ];
  }
  if (type === 'audiobook') {
    return [
      ['series_folder', 'Book folder'],
      ['volume', 'Audio file'],
    ];
  }
  return [
    ['series_folder', 'Series folder'],
    ['volume_subfolder', 'Volume subfolder'],
    ['volume', type === 'comic' ? 'Issue file' : 'Volume file'],
    ['chapter', 'Chapter file'],
    ['batch', 'Chapter batch file'],
  ];
}

const EMPTY: NamingTemplates = {
  series_folder: '',
  volume: '',
  chapter: '',
  batch: '',
  volume_subfolder: '',
};

const check = (key: NamingKey, value: string, type: ServerType) =>
  key === 'volume_subfolder' && value === ''
    ? ({ ok: true, preview: '' } as const)
    : previewFor(key, value, type);

export default function Naming() {
  const t = useTokens();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const [type, setType] = useState<ServerType>('manga');
  const [pending, setPending] = useState<ServerType | null>(null);
  const q = useNamingTemplates(type);
  // Members can read the templates (GET is open to them) but not change them.
  const canEdit = useMe().data?.role === 'admin';
  const storage = useStorage(canEdit);
  const save = useSaveNaming(type);
  const form = useDirty<NamingTemplates>(q.data?.templates ?? EMPTY);
  const { dirty, rebase } = form;
  const [focus, setFocus] = useState<NamingKey>('volume');
  const sel = useRef<Partial<Record<NamingKey, number>>>({});
  const [cursor, setCursor] = useState<{ key: NamingKey; at: number } | null>(null);

  // Seed (and re-seed after a save or a type switch) while the form is clean.
  const seedKey = q.data ? `${q.data.contentType}:${JSON.stringify(q.data.templates)}` : '';
  useEffect(() => {
    if (q.data && q.data.contentType === type && !dirty) rebase(q.data.templates);
  }, [seedKey, type]);

  const loaded = q.data !== undefined && q.data.contentType === type;
  const rows = rowsFor(type);
  const results = rows.map(([k]) => check(k, form.v[k], type));
  const errs = results.filter((r) => !r.ok);
  const root = storage.data?.contentTypePaths[type]?.libraryRoot || DEFAULT_ROOT[type];
  const folder = check('series_folder', form.v.series_folder, type);
  const file = check('volume', form.v.volume, type);

  const switchTo = (next: ServerType) => {
    if (next === type) return;
    if (dirty) setPending(next);
    else setType(next);
  };

  const insert = (token: string) => {
    const cur = form.v[focus];
    const at = Math.min(sel.current[focus] ?? cur.length, cur.length);
    form.set({ [focus]: cur.slice(0, at) + token + cur.slice(at) });
    sel.current[focus] = at + token.length;
    setCursor({ key: focus, at: at + token.length });
  };

  const onSave = gate(async () => {
    try {
      const saved = await save.mutateAsync(form.v);
      form.commit();
      toast({ message: 'Naming saved. Applies to new imports.', tone: 'ok' });
      promptRenameFiles(misplacedFilesOf(saved), { kind: 'all' });
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't save the templates."), tone: 'err' });
    }
  });

  const focusLabel = rows.find(([k]) => k === focus)?.[1] ?? rows[0]![1];

  return (
    <LibraryPage
      title="Naming"
      testID="screen-naming"
      readonlyTestID="naming-readonly-note"
      memberReadOnly
      offlineMessage="Naming settings load again when you reconnect."
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={
              !online
                ? 'Reconnect to save'
                : errs.length > 0
                  ? 'Fix the template errors before saving'
                  : null
            }
            saving={save.isPending}
            onDiscard={form.discard}
            onSave={() => void onSave()}
          />
        ) : undefined
      }
    >
      <Lead>
        How folders and files are named when something is imported. Changes apply to new imports;
        use Rename all in the Library to re-apply them.
      </Lead>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginTop: 16, marginHorizontal: -20 }}
        contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }}
      >
        {SERVER_TYPES.map((ct) => {
          const on = ct === type;
          const kit = toKitType(ct);
          return (
            <Pressable
              key={ct}
              testID={`naming-ct-${ct}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => switchTo(ct)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                height: 36,
                paddingHorizontal: 12,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: on ? t.primary : t.border,
                backgroundColor: on ? t.primary : t.elevated,
              }}
            >
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  backgroundColor: typeColor(t, kit),
                }}
              />
              <Text
                style={{
                  fontFamily: fonts.sans.medium,
                  fontSize: 13.5,
                  color: on ? t.primaryFg : t.text,
                }}
              >
                {TYPE_PLURAL[kit]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <SettingsQueryState
        testID="naming"
        online={online}
        isLoading={q.isLoading || (q.data !== undefined && !loaded)}
        isError={q.isError}
        hasData={loaded}
        onRetry={() => void q.refetch()}
        errorTitle="Couldn't load naming templates"
        skeletonHeight={320}
      >
        <View
          testID="naming-example"
          style={{
            marginTop: 16,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.sunken,
            padding: 14,
          }}
        >
          <Eyebrow>Example result</Eyebrow>
          <Text
            testID="naming-example-text"
            style={{
              marginTop: 6,
              fontFamily: fonts.mono.regular,
              fontSize: 12.5,
              lineHeight: 20,
              color: t.text,
            }}
          >
            {!folder.ok || !file.ok ? (
              <Text style={{ color: t.err }}>Fix the template errors to see an example.</Text>
            ) : (
              <>
                <Text style={{ color: t.textMuted }}>{root}/</Text>
                <Text style={{ color: t.primary }}>{folder.preview}</Text>
                {`/${file.preview}`}
              </>
            )}
          </Text>
        </View>

        <View style={{ marginTop: 20 }}>
          <Card
            title="Templates"
            testID="naming-templates"
            action={
              !canEdit ? undefined : (
                <Pressable
                  testID="naming-reset"
                  accessibilityRole="button"
                  onPress={() => form.set({ ...NAMING_DEFAULTS_BY_TYPE[type] })}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 }}
                >
                  <RotateCcw size={14} color={t.primary} />
                  <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.primary }}>
                    Reset
                  </Text>
                </Pressable>
              )
            }
          >
            {rows.map(([key, label], i) => (
              <TemplateField
                key={key}
                testID={`naming-input-${key}`}
                label={label}
                value={form.v[key]}
                editable={canEdit}
                result={results[i]!}
                focused={focus === key}
                placeholder={key === 'volume_subfolder' ? 'Leave empty to skip' : ''}
                selection={cursor?.key === key ? { start: cursor.at, end: cursor.at } : undefined}
                onFocus={() => setFocus(key)}
                onSelectionChange={(start) => {
                  sel.current[key] = start;
                  if (cursor?.key === key) setCursor(null);
                }}
                onChangeText={(v) => form.set({ [key]: v })}
                previewTestID={`naming-preview-${key}`}
              />
            ))}
          </Card>
        </View>

        {canEdit ? (
          <View style={{ marginTop: 20 }}>
            <Eyebrow>{`Insert a token into ${focusLabel}`}</Eyebrow>
            <View style={{ marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {TOKENS.map((tok) => (
                <Pressable
                  key={tok}
                  testID={`naming-token-${tok.slice(1, -1)}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Insert ${tok}`}
                  onPress={() => insert(tok)}
                  style={{
                    height: 32,
                    paddingHorizontal: 10,
                    borderRadius: 999,
                    borderWidth: 1,
                    justifyContent: 'center',
                    borderColor: tok === '{group_path}' ? t.primary : t.border,
                    backgroundColor: t.elevated,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.mono.regular,
                      fontSize: 12,
                      color: tok === '{group_path}' ? t.primary : t.text,
                    }}
                  >
                    {tok}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={[text.rowSub, { marginTop: 8, color: t.textMuted }]}>
              {'{group_path}'} is the library group as nested folders and is empty for ungrouped
              series. :00 pads numbers.
            </Text>
          </View>
        ) : null}
      </SettingsQueryState>

      <AdaptiveSheet
        testID="naming-discard-sheet"
        open={pending !== null}
        onClose={() => setPending(null)}
        label="Discard changes"
        title="Discard template changes?"
        sub={`You edited ${TYPE_PLURAL[toKitType(type)]} templates but haven't saved.`}
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 8 }}>
          <Button
            testID="naming-discard-confirm"
            label="Discard and switch"
            variant="danger"
            size="lg"
            onPress={() => {
              const next = pending;
              setPending(null);
              form.discard();
              if (next) setType(next);
            }}
          />
          <Button
            testID="naming-discard-cancel"
            label="Keep editing"
            variant="ghost"
            onPress={() => setPending(null)}
          />
        </View>
      </AdaptiveSheet>
    </LibraryPage>
  );
}

function TemplateField({
  testID,
  previewTestID,
  label,
  value,
  editable,
  result,
  focused,
  placeholder,
  selection,
  onFocus,
  onSelectionChange,
  onChangeText,
}: {
  testID: string;
  previewTestID: string;
  label: string;
  value: string;
  editable: boolean;
  result: ReturnType<typeof previewFor>;
  focused: boolean;
  placeholder: string;
  selection: { start: number; end: number } | undefined;
  onFocus: () => void;
  onSelectionChange: (start: number) => void;
  onChangeText: (v: string) => void;
}) {
  const t = useTokens();
  return (
    <View>
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>{label}</Text>
      <TextInput
        disableFullscreenUI
        testID={testID}
        accessibilityLabel={label}
        value={value}
        editable={editable}
        onChangeText={onChangeText}
        onFocus={onFocus}
        onSelectionChange={(e) => onSelectionChange(e.nativeEvent.selection.start)}
        selection={selection}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        selectionColor={t.primary}
        style={{
          marginTop: 8,
          height: 48,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: !result.ok ? t.err : focused ? t.primary : t.input,
          backgroundColor: t.sunken,
          paddingHorizontal: 14,
          color: t.text,
          fontFamily: fonts.mono.regular,
          fontSize: 13.5,
        }}
      />
      <Text
        testID={previewTestID}
        style={{
          marginTop: 6,
          fontFamily: fonts.mono.regular,
          fontSize: 11.5,
          color: result.ok ? t.textMuted : t.err,
        }}
      >
        {result.ok ? (value ? `-> ${result.preview}` : 'Skipped') : result.error}
      </Text>
    </View>
  );
}
