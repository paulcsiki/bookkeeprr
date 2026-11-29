import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Sheet, SheetHeader, Spinner, TabletDialog, toast } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useGroupMutations } from '@/api/hooks';
import { groupErrorMessage } from './errors';
import { descendantGroupIds, type GroupNode } from './lib';

interface Props {
  group: GroupNode | null;
  groups: GroupNode[];
  visible: boolean;
  onClose: () => void;
  /** Fires after the server confirmed the delete, with the deleted group's parentId. */
  onDeleted: (parentId: number | null) => void;
}

/**
 * Delete a group (mock `DeleteSheet`). The server cascades to the subgroups
 * AND their series (library rows only, files on disk stay), so the copy says
 * exactly that and any non-empty subtree needs the group's exact name typed
 * before the solid red button arms. A truly empty leaf skips the gate.
 */
export function DeleteGroupConfirmSheet({
  group: target,
  groups,
  visible,
  onClose,
  onDeleted,
}: Props) {
  const t = useTokens();
  const { isTablet } = useLayout();
  const { deleteGroup } = useGroupMutations();
  const [last, setLast] = useState<GroupNode | null>(target);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (target) setLast(target);
  }, [target]);
  useEffect(() => {
    if (!visible) return;
    setTyped('');
    setError(null);
  }, [visible, target]);

  const group = target ?? last;
  if (group === null) return null;

  const sub = descendantGroupIds(groups, group.id).size - 1;
  const m = group.seriesCount;
  const needsTypedName = sub > 0 || m > 0;
  const armed = !needsTypedName || typed === group.name;
  const disabled = !armed || deleteGroup.isPending;

  function onConfirm() {
    if (group === null) return;
    setError(null);
    const { name, parentId } = group;
    deleteGroup.mutate(
      { id: group.id },
      {
        onSuccess: () => {
          onDeleted(parentId);
          toast({ message: `Deleted "${name}"`, tone: 'ok' });
          onClose();
        },
        onError: (e) =>
          setError(groupErrorMessage(e, "Couldn't delete the group. Check the server.")),
      },
    );
  }

  const strong = { fontFamily: fonts.sans.semibold, color: t.text };
  const copy = needsTypedName ? (
    <>
      {'This removes '}
      {sub > 0 ? (
        <Text style={strong}>{`${sub} ${sub === 1 ? 'subgroup' : 'subgroups'} and `}</Text>
      ) : null}
      <Text style={strong}>{`${m} series`}</Text>
      {' from your library. Files on disk are not touched.'}
    </>
  ) : (
    'This group is empty. Files on disk are not touched.'
  );
  if (isTablet) {
    // iPad alert / M3 dialog with the same type-the-name gate.
    return (
      <TabletDialog
        testID="delete-group"
        open={visible}
        onClose={onClose}
        danger
        title={`Delete "${group.name}"?`}
        body={
          <Text
            style={{
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              lineHeight: 20,
              color: t.textMuted,
            }}
          >
            {copy}
          </Text>
        }
        confirm="Delete group"
        confirmDisabled={!armed}
        busy={deleteGroup.isPending}
        onConfirm={onConfirm}
      >
        {needsTypedName ? (
          <TextInput
            disableFullscreenUI
            testID="delete-group-input"
            accessibilityLabel="Group name to confirm"
            value={typed}
            onChangeText={(v) => {
              setTyped(v);
              setError(null);
            }}
            autoCorrect={false}
            autoCapitalize="none"
            maxLength={40}
            placeholder={`Type "${group.name}" to confirm`}
            placeholderTextColor={t.textMuted}
            selectionColor={t.err}
            style={{
              height: 48,
              paddingHorizontal: 14,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: error ? t.err : t.input,
              backgroundColor: t.sunken,
              fontFamily: fonts.sans.regular,
              fontSize: 16,
              color: t.text,
            }}
          />
        ) : null}
        {error ? (
          <Text
            testID="delete-group-error"
            accessibilityRole="alert"
            style={{ marginTop: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}
      </TabletDialog>
    );
  }
  return (
    <Sheet
      open={visible}
      onClose={onClose}
      label="Delete group"
      avoidKeyboard
      testID="delete-group-sheet"
    >
      <SheetHeader title={`Delete "${group.name}"?`} onClose={onClose} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 14 }}>
        <Text
          style={{
            fontFamily: fonts.sans.regular,
            fontSize: 14.5,
            lineHeight: 21,
            color: t.textMuted,
          }}
        >
          {needsTypedName ? (
            <>
              {'This removes '}
              {sub > 0 ? (
                <Text style={strong}>{`${sub} ${sub === 1 ? 'subgroup' : 'subgroups'} and `}</Text>
              ) : null}
              <Text style={strong}>{`${m} series`}</Text>
              {' from your library. Files on disk are not touched.'}
            </>
          ) : (
            'This group is empty. Files on disk are not touched.'
          )}
        </Text>
        {needsTypedName ? (
          <View style={{ gap: 8 }}>
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
              Type the group name to confirm
            </Text>
            <TextInput
              disableFullscreenUI
              testID="delete-group-input"
              accessibilityLabel="Group name to confirm"
              value={typed}
              onChangeText={(v) => {
                setTyped(v);
                setError(null);
              }}
              autoCorrect={false}
              autoCapitalize="none"
              maxLength={40}
              placeholder={group.name}
              placeholderTextColor={t.textMuted}
              selectionColor={t.err}
              style={{
                height: 52,
                paddingHorizontal: 16,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: error ? t.err : t.input,
                backgroundColor: t.sunken,
                fontFamily: fonts.sans.regular,
                fontSize: 16,
                color: t.text,
              }}
            />
          </View>
        ) : null}
        {error ? (
          <Text
            testID="delete-group-error"
            accessibilityRole="alert"
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}
        <Pressable
          testID="delete-group-confirm"
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onConfirm}
          style={({ pressed }) => ({
            height: 52,
            borderRadius: 16,
            flexDirection: 'row',
            gap: 8,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.err,
            opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
          })}
        >
          {deleteGroup.isPending ? <Spinner color={t.statusFg} /> : null}
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.statusFg }}>
            {deleteGroup.isPending ? 'Deleting...' : 'Delete group'}
          </Text>
        </Pressable>
      </View>
    </Sheet>
  );
}
