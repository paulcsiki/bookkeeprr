// "Downloads from other accounts on this device: N MB" with Remove (MP7-5).
// Another account's (or server's) downloads stay on the phone for that
// account's return and are never listed or opened here; this row is the only
// trace, so the space can be freed.

import { Alert, Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatBytes } from '@bookkeeprr/logic';
import { otherAccountsDownloads, removeOtherAccountsDownloads } from '@/state/readerDownloadsStore';
import { currentDownloadsSlug } from '@/state/downloadsOwner';
import { toast, useDeviceNoun } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

export const OTHER_ACCOUNTS_KEY = ['offline-downloads-other-accounts'] as const;

export function OtherAccountsDownloads({ onRemoved }: { onRemoved?: () => void } = {}) {
  const device = useDeviceNoun();
  const t = useTokens();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: [...OTHER_ACCOUNTS_KEY, currentDownloadsSlug() ?? 'none'],
    queryFn: otherAccountsDownloads,
    networkMode: 'always',
    staleTime: 30_000,
  });
  const remove = useMutation({
    networkMode: 'always',
    mutationFn: removeOtherAccountsDownloads,
    onSuccess: () => {
      toast({ message: 'Removed downloads from other accounts' });
    },
    onError: () => {
      toast({
        message: 'Some downloads could not be removed',
        sub: `Try again, or free space from ${device}'s settings.`,
        tone: 'err',
      });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: OTHER_ACCOUNTS_KEY });
      onRemoved?.();
    },
  });
  const bytes = q.data?.bytes ?? 0;
  // Owner-only folders (nothing downloaded) count 0 B: no row then (R10-3).
  if (!q.data || bytes <= 0) return null;
  const confirm = () =>
    Alert.alert(
      'Remove downloads from other accounts?',
      'They are deleted from this device. Those accounts can download them again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => remove.mutate() },
      ],
    );
  return (
    <View
      testID="downloads-other-accounts"
      style={{
        marginTop: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        paddingHorizontal: 14,
        paddingVertical: 12,
      }}
    >
      <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.text }}>
        {'Downloads from other accounts on this device: '}
        <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>{formatBytes(bytes)}</Text>
      </Text>
      <Pressable
        testID="btn-downloads-other-accounts-remove"
        accessibilityRole="button"
        disabled={remove.isPending}
        onPress={confirm}
        hitSlop={8}
      >
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.err }}>Remove</Text>
      </Pressable>
    </View>
  );
}
