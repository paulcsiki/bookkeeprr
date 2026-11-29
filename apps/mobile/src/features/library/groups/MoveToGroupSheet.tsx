import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Check, Folder, FolderPlus, Library as LibraryIcon } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import { AdaptiveSheet, Button, sheetListStyle, toast } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useGroupMutations, useLibraryGroups, useMe, useMoveSeriesToGroup } from '@/api/hooks';
import { LibraryGroup, misplacedFilesOf } from '@/api/schemas';
import { promptRenameFiles } from '@/features/library/renamePrompt';
import { groupErrorMessage } from './errors';
import { displayPath, pickerOptions } from './lib';

export interface MoveSeries {
  id: number;
  title: string;
  coverUrl: string | null;
  groupId: number | null;
}

interface Props {
  /** One series (long-press, series detail) or several (Android selection). */
  series: MoveSeries | MoveSeries[];
  visible: boolean;
  onClose: () => void;
  /** Called after a successful move (the Android selection clears itself). */
  onMoved?: (() => void) | undefined;
}

function RadioRow({
  testID,
  label,
  depth,
  on,
  icon: Icon,
  first,
  onPress,
}: {
  testID: string;
  label: string;
  depth: number;
  on: boolean;
  icon: LucideIcon;
  first: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 52,
        paddingRight: 14,
        paddingLeft: 14 + depth * 22,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: t.border,
        backgroundColor: pressed ? t.hover : TRANSPARENT,
      })}
    >
      <Icon size={18} color={t.textMuted} />
      <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}>
        {label}
      </Text>
      <View
        style={{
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
    </Pressable>
  );
}

/**
 * "Move to group" (mock `MoveSheet`): what moves and where it is now, a radio
 * tree (Library (no group) + nested groups), a dashed "New group in X" that
 * creates inline under the selection (admins; the group routes are
 * admin-only), and "Move to X" / "Already here". A successful move shows a
 * toast with Undo that puts every series back where it was.
 */
export function MoveToGroupSheet({ series, visible, onClose, onMoved }: Props) {
  const t = useTokens();
  const { height } = useWindowDimensions();
  // The tablet sheet pads its own body; the phone sheet's children pad themselves.
  const pad = useLayout().isTablet ? 0 : 20;
  const groupsQ = useLibraryGroups();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const move = useMoveSeriesToGroup();
  const { createGroup } = useGroupMutations();
  const list = Array.isArray(series) ? series : [series];
  const single = list.length === 1 ? list[0]! : null;
  const startAt = single ? single.groupId : null;

  const [selection, setSelection] = useState<number | null>(startAt);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [created, setCreated] = useState<{ id: number; name: string } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const key = list.map((s) => `${s.id}:${s.groupId}`).join(',');

  useEffect(() => {
    if (!visible) return;
    setSelection(startAt);
    setNewOpen(false);
    setNewName('');
    setCreated(null);
    setCreateError(null);
    setMoveError(null);
  }, [visible, key]);

  const groups = groupsQ.data?.groups ?? [];
  const tree = pickerOptions(groups).filter((o) => o.id !== null);
  const nameOf = (id: number | null) =>
    id === null
      ? 'Library'
      : (groups.find((g) => g.id === id)?.name ?? (created?.id === id ? created.name : '...'));
  const unchanged = list.every((s) => s.groupId === selection);
  const busy = moving || move.isPending || createGroup.isPending;

  function onCreate() {
    const name = newName.trim();
    if (!name) return;
    setCreateError(null);
    createGroup.mutate(
      { name, parentId: selection },
      {
        onSuccess: (raw) => {
          const g = LibraryGroup.parse(raw);
          setCreated({ id: g.id, name: g.name });
          setSelection(g.id);
          setNewOpen(false);
          setNewName('');
        },
        onError: (e) =>
          setCreateError(groupErrorMessage(e, "Couldn't create the group. Check the server.")),
      },
    );
  }

  async function onConfirm() {
    setMoveError(null);
    setMoving(true);
    const before = list
      .filter((s) => s.groupId !== selection)
      .map((s) => ({ seriesId: s.id, groupId: s.groupId }));
    try {
      let misplaced = 0;
      for (const b of before) {
        misplaced += misplacedFilesOf(
          await move.mutateAsync({ seriesId: b.seriesId, groupId: selection }),
        );
      }
      const what = single ? `"${single.title}"` : `${list.length} series`;
      toast({
        message: `Moved ${what} to ${nameOf(selection)}`,
        tone: 'ok',
        action: {
          label: 'Undo',
          onPress: () => {
            for (const b of before) move.mutate(b);
          },
        },
      });
      // One series opens its own rename preview; several open Rename all.
      promptRenameFiles(
        misplaced,
        single ? { kind: 'series', seriesId: single.id } : { kind: 'all' },
      );
      onMoved?.();
      onClose();
    } catch {
      setMoveError("Couldn't move the series. Check the server.");
    } finally {
      setMoving(false);
    }
  }

  const sub = single
    ? `${single.title} · now in ${single.groupId !== null ? displayPath(groups, single.groupId) || nameOf(single.groupId) : 'Library'}`
    : `${list.length} series selected`;

  return (
    <AdaptiveSheet
      selfScrolling
      open={visible}
      onClose={onClose}
      label="Move to group"
      title="Move to group"
      sub={sub}
      tall
      avoidKeyboard
      testID="move-sheet"
    >
      <ScrollView
        style={sheetListStyle(height, 0.5)}
        contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: 12, gap: 10 }}
        keyboardShouldPersistTaps="handled"
      >
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Destination"
          style={{
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
            overflow: 'hidden',
          }}
        >
          <RadioRow
            testID="move-row-root"
            label="Library (no group)"
            depth={0}
            icon={LibraryIcon}
            on={selection === null}
            first
            onPress={() => setSelection(null)}
          />
          {tree.map((o) => (
            <RadioRow
              key={o.id}
              testID={`move-row-${o.id}`}
              label={o.name}
              depth={o.depth}
              icon={Folder}
              on={selection === o.id}
              first={false}
              onPress={() => setSelection(o.id)}
            />
          ))}
        </View>
        {isAdmin ? (
          newOpen ? (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TextInput
                  disableFullscreenUI
                  testID="move-new-group-input"
                  accessibilityLabel="New group name"
                  value={newName}
                  onChangeText={(v) => {
                    setNewName(v);
                    setCreateError(null);
                  }}
                  onSubmitEditing={onCreate}
                  autoFocus
                  maxLength={40}
                  placeholder="Group name"
                  placeholderTextColor={t.textMuted}
                  selectionColor={t.primary}
                  style={{
                    flex: 1,
                    height: 48,
                    paddingHorizontal: 14,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: createError ? t.err : t.input,
                    backgroundColor: t.sunken,
                    fontFamily: fonts.sans.regular,
                    fontSize: 15,
                    color: t.text,
                  }}
                />
                <Button
                  testID="move-new-group-create"
                  size="md"
                  label={createGroup.isPending ? 'Creating...' : 'Create'}
                  disabled={createGroup.isPending || newName.trim().length === 0}
                  onPress={onCreate}
                />
              </View>
              {createError ? (
                <Text
                  testID="move-create-error"
                  style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
                >
                  {createError}
                </Text>
              ) : null}
            </View>
          ) : (
            <Pressable
              testID="move-new-group"
              accessibilityRole="button"
              onPress={() => {
                setNewOpen(true);
                setCreateError(null);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 52,
                paddingHorizontal: 14,
                borderRadius: 16,
                borderWidth: 1,
                borderStyle: 'dashed',
                borderColor: t.border,
                backgroundColor: pressed ? t.hover : TRANSPARENT,
              })}
            >
              <FolderPlus size={18} color={t.primary} />
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.primary }}>
                {selection === null ? 'New group' : `New group in ${nameOf(selection)}`}
              </Text>
            </Pressable>
          )
        ) : null}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: pad,
          paddingTop: 12,
          gap: 10,
          borderTopWidth: 1,
          borderTopColor: t.border,
        }}
      >
        {moveError ? (
          <Text
            testID="move-error"
            accessibilityRole="alert"
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {moveError}
          </Text>
        ) : null}
        <Button
          testID="move-confirm"
          size="lg"
          loading={moving}
          label={moving ? 'Moving...' : unchanged ? 'Already here' : `Move to ${nameOf(selection)}`}
          disabled={unchanged || busy}
          onPress={onConfirm}
        />
      </View>
    </AdaptiveSheet>
  );
}
