import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AdaptiveSheet, Button, TextField } from '@/components/kit';
import { parseThrough } from './model';

export type GranularityChoice = { switchToChapters: boolean; ownedThroughChapter?: number };

/**
 * "Switch to chapters?" for a volume series whose Suwayomi chapters cannot be
 * mapped to volumes. With volume files on disk it also asks how far they go
 * (chapters up to that number count as owned).
 */
export function GranularitySheet({
  open,
  ownedVolumeFiles,
  onChoose,
  onCancel,
}: {
  open: boolean;
  ownedVolumeFiles: number;
  onChoose: (c: GranularityChoice) => void;
  onCancel: () => void;
}) {
  const [through, setThrough] = useState('');
  const parsed = parseThrough(through);
  // Never carry a chapter typed for an earlier question into a new one.
  useEffect(() => {
    if (open) setThrough('');
  }, [open]);
  return (
    <AdaptiveSheet
      testID="granularity-sheet"
      open={open}
      onClose={onCancel}
      label="Switch to chapters"
      avoidKeyboard
      title="Switch to chapters?"
      sub="bookkeeprr can't tell which chapters belong to which volume for this series, so Suwayomi chapters can never be bundled."
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
        {ownedVolumeFiles > 0 ? (
          <TextField
            testID="granularity-through"
            label="Your volumes cover up to which chapter?"
            value={through}
            onChangeText={setThrough}
            keyboardType="decimal-pad"
            placeholder="Leave blank if unsure"
            helper={`Chapters up to this number count as owned. ${ownedVolumeFiles} volume file${ownedVolumeFiles === 1 ? '' : 's'} on disk.`}
            error={parsed.ok ? undefined : 'Enter a chapter number.'}
            mono
          />
        ) : null}
        <Button
          testID="granularity-switch"
          label="Switch to chapters"
          size="lg"
          disabled={!parsed.ok}
          onPress={() =>
            onChoose(
              ownedVolumeFiles > 0 && parsed.value !== undefined
                ? { switchToChapters: true, ownedThroughChapter: parsed.value }
                : { switchToChapters: true },
            )
          }
        />
        <Button
          testID="granularity-keep"
          label="Keep volumes"
          variant="secondary"
          size="lg"
          onPress={() => onChoose({ switchToChapters: false })}
        />
      </View>
    </AdaptiveSheet>
  );
}
