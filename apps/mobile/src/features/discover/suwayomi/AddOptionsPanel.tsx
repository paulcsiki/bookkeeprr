import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Segmented, TextField } from '@/components/kit';
import type { AddOptions, Monitoring } from '@/api/add-body';
import { useLibraryGroups } from '@/api/hooks/useLibraryGroups';
import { defaultProfileId, useQualityProfiles } from '@/api/hooks/useQualityProfiles';
import { pickerOptions } from '@/features/library/groups/lib';
import { OptionField, PickRow } from '@/screens/discover/DiscoverDetailSheet';
import { defaultFolderHint, MONITORING_OPTIONS } from '../model';

export type AddChoiceState = {
  profileId: number | undefined;
  groupId: number | null;
  options: AddOptions;
};

/**
 * The Add options of a Suwayomi add (the detail sheet's fields for manga and
 * comics): folder, monitoring, track by (manga; chapters by default, as
 * Suwayomi delivers chapters), quality profile and group.
 */
export function useAddOptionsState(type: 'manga' | 'comic') {
  const profilesQ = useQualityProfiles();
  const profiles = useMemo(() => profilesQ.data ?? [], [profilesQ.data]);
  const [folder, setFolder] = useState('');
  const [monitoring, setMonitoring] = useState<Monitoring>('all');
  const [granularity, setGranularity] = useState<'volume' | 'chapter'>('chapter');
  const [profileId, setProfileId] = useState<number | undefined>(undefined);
  const [groupId, setGroupId] = useState<number | null>(null);
  useEffect(() => {
    if (profileId === undefined && profiles.length > 0) setProfileId(defaultProfileId(profiles));
  }, [profiles, profileId]);
  const choice: AddChoiceState = {
    profileId,
    groupId,
    options: {
      rootPath: folder,
      monitoring,
      ...(type === 'manga' ? { granularity } : {}),
    },
  };
  /** The options for the content type actually added (track by is manga only). */
  const optionsFor = (contentType: string): AddOptions => ({
    rootPath: folder,
    monitoring,
    ...(contentType === 'manga' ? { granularity } : {}),
  });
  return {
    choice,
    optionsFor,
    profiles,
    profilesLoading: profilesQ.isLoading,
    fields: {
      folder,
      setFolder,
      monitoring,
      setMonitoring,
      granularity,
      setGranularity,
      profileId,
      setProfileId,
      groupId,
      setGroupId,
    },
  };
}

export function AddOptionsPanel({
  type,
  title,
  state,
}: {
  type: 'manga' | 'comic';
  title: string;
  state: ReturnType<typeof useAddOptionsState>;
}) {
  const f = state.fields;
  const groupsQ = useLibraryGroups();
  const groupOptions = useMemo(
    () =>
      pickerOptions(groupsQ.data?.groups ?? []).map((o) => ({
        value: o.id ?? 0,
        label:
          o.id === null
            ? 'Library root'
            : (groupsQ.data?.groups.find((g) => g.id === o.id)?.path ?? o.name),
      })),
    [groupsQ.data],
  );
  return (
    <View testID="suwayomi-add-options" style={{ gap: 16 }}>
      <TextField
        testID="discover-add-folder"
        label="Folder"
        value={f.folder}
        onChangeText={f.setFolder}
        placeholder={defaultFolderHint(type, title)}
        helper="Leave empty to use your media folder."
        autoCapitalize="none"
        autoCorrect={false}
      />
      <OptionField label="Monitoring">
        <PickRow
          testID="discover-monitor"
          value={f.monitoring}
          options={MONITORING_OPTIONS}
          onChange={f.setMonitoring}
        />
      </OptionField>
      {type === 'manga' ? (
        <OptionField label="Track by">
          <Segmented
            testID="discover-track"
            size="sm"
            label="Track by"
            value={f.granularity}
            onChange={f.setGranularity}
            options={[
              { value: 'volume', label: 'Volumes' },
              { value: 'chapter', label: 'Chapters' },
            ]}
          />
        </OptionField>
      ) : null}
      {state.profiles.length > 0 && f.profileId !== undefined ? (
        <OptionField label="Quality profile">
          <PickRow
            testID="discover-profile"
            value={f.profileId}
            options={state.profiles.map((p) => ({ value: p.id, label: p.name }))}
            onChange={f.setProfileId}
          />
        </OptionField>
      ) : null}
      <OptionField label="Add into">
        <PickRow
          testID="discover-group"
          value={f.groupId ?? 0}
          options={groupOptions.length > 0 ? groupOptions : [{ value: 0, label: 'Library root' }]}
          onChange={(v) => f.setGroupId(v === 0 ? null : v)}
        />
      </OptionField>
    </View>
  );
}
