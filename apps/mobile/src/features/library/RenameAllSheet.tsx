import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { AdaptiveSheet, Button, toast } from '@/components/kit';
import { useApplyRenameAll, useRenameAllPreview } from '@/api/hooks/useRenameAll';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';

const SHOWN = 12;

/**
 * Library > Rename all (admin): the dry-run list of series whose folder or
 * files would move under the current naming templates, then Apply, which
 * starts a background job (progress in Activity). Nothing moves before Apply.
 */
export function RenameAllSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTokens();
  const pad = useLayout().isTablet ? 0 : 20;
  const preview = useRenameAllPreview(open);
  const apply = useApplyRenameAll();
  const series = preview.data?.series ?? [];
  const total = preview.data?.totalChanges ?? 0;

  const onApply = () =>
    apply.mutate(undefined, {
      onSuccess: (r) => {
        onClose();
        toast(
          r.started
            ? { message: 'Renaming in the background', sub: 'Progress shows in Activity.' }
            : { message: 'A rename is already running', sub: 'Progress shows in Activity.' },
        );
      },
      onError: () => toast({ message: "Couldn't start the rename", tone: 'err' }),
    });

  return (
    <AdaptiveSheet
      selfScrolling
      open={open}
      onClose={onClose}
      label="Rename all"
      title="Rename all"
      sub="Move every series' folder and files to match your naming templates."
      testID="rename-all-sheet"
    >
      <View style={{ flexShrink: 1, paddingHorizontal: pad, paddingBottom: 8, gap: 8 }}>
        {preview.isLoading ? (
          <ActivityIndicator testID="rename-all-loading" color={t.textMuted} />
        ) : preview.isError ? (
          <Text testID="rename-all-error" style={[text.bodySm, { color: t.err }]}>
            Couldn&apos;t work out the renames. Try again.
          </Text>
        ) : series.length === 0 ? (
          <Text testID="rename-all-none" style={[text.bodySm, { color: t.textMuted }]}>
            Everything already matches your naming templates.
          </Text>
        ) : (
          // Scrolls on its own so a long preview never pushes Apply off a
          // phone sheet (the sheet caps its height and does not scroll).
          <ScrollView
            testID="rename-all-list"
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: 8 }}
          >
            <Text testID="rename-all-summary" style={[text.bodySm, { color: t.textMuted }]}>
              <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>{total}</Text>
              {` ${total === 1 ? 'change' : 'changes'} across `}
              <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>{series.length}</Text>
              {' series.'}
            </Text>
            {series.slice(0, SHOWN).map((s) => {
              const n = s.files.length + (s.folder.changed ? 1 : 0);
              return (
                <View
                  key={s.seriesId}
                  testID={`rename-all-row-${s.seriesId}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: t.border,
                    backgroundColor: t.elevated,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                  }}
                >
                  <Text numberOfLines={1} style={[text.body, { flex: 1, color: t.text }]}>
                    {s.title}
                  </Text>
                  <Text
                    style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
                  >
                    {s.folder.changed ? `folder + ${s.files.length}` : `${n}`}
                  </Text>
                </View>
              );
            })}
            {series.length > SHOWN ? (
              <Text style={[text.bodySm, { color: t.textMuted }]}>
                {`And ${series.length - SHOWN} more.`}
              </Text>
            ) : null}
          </ScrollView>
        )}
        <View style={{ marginTop: 8 }}>
          <Button
            testID="rename-all-apply"
            size="lg"
            label={
              apply.isPending ? 'Starting' : `Rename ${total} ${total === 1 ? 'item' : 'items'}`
            }
            loading={apply.isPending}
            disabled={total === 0 || apply.isPending}
            onPress={onApply}
          />
        </View>
      </View>
    </AdaptiveSheet>
  );
}
