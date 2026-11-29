import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Check, ChevronRight, FolderInput, Trash2, X } from 'lucide-react-native';
import { Section, Segmented, TextField, toast } from '@/components/kit';
import type { SeriesDetail } from '@/api/schemas';
import { useQualityProfiles } from '@/api/hooks/useQualityProfiles';
import { useUpdateSeries, type SeriesPatch } from '@/api/hooks/useSeriesDetail';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import {
  MONITOR_META,
  isSingleItem,
  monitoringOf,
  monitoringOptions,
  parseTerms,
  type Monitoring,
} from './model';
import { Hint, Panel } from './parts';
import { CollectionSetting } from '@/features/collections/CollectionSetting';

export type SettingsValues = {
  monitoring: Monitoring;
  rootPath: string;
  granularity: 'volume' | 'chapter';
  qualityProfileId: number | null;
  terms: string[];
};

/**
 * The monitoring radio to check. Ebooks and audiobooks only offer All / None,
 * but one saved before that rule may still store `missing` or `future`: show
 * what the server would store for it (`missing` -> All, `future` -> None) so
 * one radio is always checked.
 */
export function settingsMonitoring(s: SeriesDetail): Monitoring {
  const m = monitoringOf(s);
  if (s.contentType !== 'ebook' && s.contentType !== 'audio') return m;
  if (m === 'missing') return 'all';
  if (m === 'future') return 'none';
  return m;
}

function baseline(s: SeriesDetail): SettingsValues {
  return {
    monitoring: settingsMonitoring(s),
    rootPath: s.rootPath ?? '',
    granularity: s.granularity === 'chapter' ? 'chapter' : 'volume',
    qualityProfileId: s.qualityProfileId ?? null,
    terms: parseTerms(s.extraSearchTermsJson),
  };
}

/** Only the fields the user changed, so a save never clobbers anything else. */
export function settingsPatch(base: SettingsValues, v: SettingsValues): SeriesPatch {
  const p: SeriesPatch = {};
  if (v.monitoring !== base.monitoring) p.monitoring = v.monitoring;
  if (v.rootPath !== base.rootPath) p.rootPath = v.rootPath.trim();
  if (v.granularity !== base.granularity) p.granularity = v.granularity;
  if (v.qualityProfileId !== base.qualityProfileId && v.qualityProfileId != null) {
    p.qualityProfileId = v.qualityProfileId;
  }
  if (JSON.stringify(v.terms) !== JSON.stringify(base.terms)) {
    p.extraSearchTermsJson = JSON.stringify(v.terms);
  }
  return p;
}

/**
 * Form state for the Settings tab, owned by the screen so the floating
 * `SaveBar` can sit outside the scroll view. The baseline rebases on fresh
 * server data only while the form is clean.
 */
export function useSeriesSettingsForm(s: SeriesDetail) {
  const serverBase = useMemo(() => baseline(s), [s]);
  const [base, setBase] = useState(serverBase);
  const [v, setV] = useState(serverBase);
  const dirty = Object.keys(settingsPatch(base, v)).length > 0;
  useEffect(() => {
    if (!dirty) {
      setBase(serverBase);
      setV(serverBase);
    }
  }, [serverBase]);
  const update = useUpdateSeries(s.id);
  const error = v.rootPath.trim() === '' ? 'A folder is required.' : null;
  const save = () => {
    const patch = settingsPatch(base, v);
    update.mutate(patch, {
      onSuccess: () => {
        setBase(v);
        toast({ message: 'Settings saved' });
      },
      onError: () => toast({ message: 'Couldn’t save the settings', tone: 'err' }),
    });
  };
  return {
    values: v,
    set: (next: Partial<SettingsValues>) => setV((cur) => ({ ...cur, ...next })),
    dirty,
    error,
    saving: update.isPending,
    discard: () => setV(base),
    save,
  };
}

export type SeriesSettingsForm = ReturnType<typeof useSeriesSettingsForm>;

/** Settings tab (mock `SettingsTab`), admin only. */
export function SettingsTab({
  s,
  form,
  onMoveGroup,
  onDelete,
}: {
  s: SeriesDetail;
  form: SeriesSettingsForm;
  onMoveGroup: () => void;
  onDelete: () => void;
}) {
  const t = useTokens();
  const v = form.values;
  const profiles = useQualityProfiles();
  const [term, setTerm] = useState('');
  const single = isSingleItem(s);
  const addTerm = () => {
    const x = term.trim();
    if (x && !v.terms.includes(x)) form.set({ terms: [...v.terms, x] });
    setTerm('');
  };

  return (
    <View testID="series-tab-settings" style={{ paddingHorizontal: 20, paddingTop: 8 }}>
      <Section title="Monitoring">
        <View style={{ marginTop: -4, marginBottom: 10 }}>
          <Hint>What bookkeeprr grabs on its own for this series.</Hint>
        </View>
        <Panel>
          <View accessibilityRole="radiogroup" accessibilityLabel="Monitoring">
            {monitoringOptions(s.contentType).map((k, i) => {
              const on = v.monitoring === k;
              return (
                <Pressable
                  key={k}
                  testID={`monitor-${k}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={MONITOR_META[k].label}
                  onPress={() => form.set({ monitoring: k })}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: t.border,
                    backgroundColor: pressed ? t.hover : TRANSPARENT,
                  })}
                >
                  <View
                    style={{
                      marginTop: 2,
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      borderWidth: 2,
                      borderColor: on ? t.primary : t.input,
                      backgroundColor: on ? t.primary : TRANSPARENT,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {on ? <Check size={12} color={t.primaryFg} strokeWidth={3.5} /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
                      {MONITOR_META[k].label}
                    </Text>
                    <Hint>{MONITOR_META[k].desc}</Hint>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Panel>
      </Section>

      <Section title="Files">
        <TextField
          testID="settings-folder"
          label="Folder"
          value={v.rootPath}
          onChangeText={(x) => form.set({ rootPath: x })}
          error={v.rootPath.trim() === '' ? 'A folder is required.' : undefined}
          helper="Changing this does not move files. Use Organize files for that."
        />
        {!single ? (
          <View style={{ marginTop: 16 }}>
            <Text
              style={{
                fontFamily: fonts.sans.medium,
                fontSize: 14,
                color: t.text,
                marginBottom: 8,
              }}
            >
              Track by
            </Text>
            <Segmented
              label="Track by"
              testID="settings-track"
              value={v.granularity}
              onChange={(g) => form.set({ granularity: g })}
              options={[
                { value: 'volume', label: 'Volumes' },
                { value: 'chapter', label: 'Chapters' },
              ]}
            />
            <View style={{ marginTop: 8 }}>
              <Hint>
                {v.granularity === 'volume'
                  ? 'Grab and file whole volumes. Chapters wait for their volume.'
                  : 'Grab chapters as they release. Good for ongoing series.'}
              </Hint>
            </View>
          </View>
        ) : null}
        {(profiles.data?.length ?? 0) > 0 ? (
          <View style={{ marginTop: 16 }}>
            <Text
              style={{
                fontFamily: fonts.sans.medium,
                fontSize: 14,
                color: t.text,
                marginBottom: 8,
              }}
            >
              Quality profile
            </Text>
            {profiles.data!.length <= 3 ? (
              <Segmented
                size="sm"
                label="Quality profile"
                testID="settings-quality"
                value={String(v.qualityProfileId ?? '')}
                onChange={(id) => form.set({ qualityProfileId: Number(id) })}
                options={profiles.data!.map((p) => ({ value: String(p.id), label: p.name }))}
              />
            ) : (
              <Panel>
                {profiles.data!.map((p, i) => (
                  <Pressable
                    key={p.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: v.qualityProfileId === p.id }}
                    onPress={() => form.set({ qualityProfileId: p.id })}
                    style={{
                      minHeight: 48,
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 14,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: t.border,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        fontFamily: fonts.sans.regular,
                        fontSize: 15,
                        color: t.text,
                      }}
                    >
                      {p.name}
                    </Text>
                    {v.qualityProfileId === p.id ? <Check size={16} color={t.primary} /> : null}
                  </Pressable>
                ))}
              </Panel>
            )}
          </View>
        ) : null}
      </Section>

      <Section title="Organization">
        <Pressable
          testID="series-group-row"
          accessibilityRole="button"
          accessibilityLabel={`Group: ${s.groupPath || 'Library root'}`}
          onPress={onMoveGroup}
          style={({ pressed }) => ({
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
          <FolderInput size={18} color={t.textMuted} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.textMuted }}>
              Group
            </Text>
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}
            >
              {s.groupPath || 'Library root'}
            </Text>
          </View>
          <ChevronRight size={16} color={t.textMuted} />
        </Pressable>
        <View style={{ marginTop: 8 }}>
          <Hint>Saved right away. The folder moves the next time files are organized.</Hint>
        </View>
        <CollectionSetting s={s} />
      </Section>

      <Section title="Search">
        <View style={{ marginTop: -4, marginBottom: 10 }}>
          <Hint>Extra names to try when searching indexers.</Hint>
        </View>
        <View
          testID="settings-terms"
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 6,
            padding: 8,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.input,
            backgroundColor: t.sunken,
          }}
        >
          {v.terms.map((x) => (
            <View
              key={x}
              style={{
                height: 32,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingLeft: 12,
                paddingRight: 4,
                borderRadius: 16,
                backgroundColor: t.elevated2,
              }}
            >
              <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.text }}>
                {x}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${x}`}
                onPress={() => form.set({ terms: v.terms.filter((y) => y !== x) })}
                style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={14} color={t.textMuted} />
              </Pressable>
            </View>
          ))}
          <TextInput
            disableFullscreenUI
            testID="settings-term-input"
            value={term}
            onChangeText={setTerm}
            onSubmitEditing={addTerm}
            submitBehavior="submit"
            returnKeyType="done"
            autoCapitalize="none"
            placeholder={v.terms.length ? 'Add another' : 'Type a name and press Done'}
            placeholderTextColor={t.textMuted}
            style={{
              flexGrow: 1,
              minWidth: 140,
              height: 32,
              paddingHorizontal: 4,
              fontFamily: fonts.sans.regular,
              fontSize: 15,
              color: t.text,
            }}
          />
        </View>
      </Section>

      <Section title="Danger zone">
        <Pressable
          testID="btn-delete-series"
          accessibilityRole="button"
          onPress={onDelete}
          style={({ pressed }) => ({
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingHorizontal: 14,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.err,
            backgroundColor: pressed ? t.hover : TRANSPARENT,
          })}
        >
          <Trash2 size={18} color={t.err} />
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.err }}>
            Delete series
          </Text>
        </Pressable>
      </Section>
    </View>
  );
}
