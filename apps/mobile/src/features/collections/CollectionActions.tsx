import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Link2, ListPlus, MoreHorizontal, MoreVertical, Pencil, Trash2 } from 'lucide-react-native';
import {
  ActionList,
  AdaptiveSheet,
  BarIconButton,
  Button,
  DropMenu,
  Field,
  Sheet,
  SheetHeader,
  TextField,
  toast,
  useKitPlatform,
  useSheetHandoff,
  type MenuItem,
} from '@/components/kit';
import type { BookSeriesDetailResponseType } from '@/api/schemas/book-series';
import { useDeleteBookSeries, useUpdateBookSeries } from '@/api/hooks/useBookSeries';
import { useOnlineGate } from '@/features/system/online';
import { useLayout } from '@/responsive/useLayout';
import type { LibraryStackParamList } from '@/navigation/types';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { reportWriteError } from './CollectionSetting';
import { bookNoun, editPatch, validCoverUrl, type CollectionEdit } from './model';

type Nav = NativeStackNavigationProp<LibraryStackParamList>;

/** The collection page's admin actions, in menu order. */
export function collectionMenuItems(h: {
  onEdit: () => void;
  onMatch: () => void;
  onAdd: () => void;
  onDelete: () => void;
}): MenuItem[] {
  return [
    { icon: Pencil, label: 'Edit', id: 'edit', onPress: h.onEdit },
    { icon: Link2, label: 'Match to provider', id: 'match', onPress: h.onMatch },
    { icon: ListPlus, label: 'Add titles', id: 'add', onPress: h.onAdd },
    { icon: Trash2, label: 'Delete', id: 'delete', onPress: h.onDelete, danger: true },
  ];
}

/**
 * Admin actions for a collection page: the More button (`bs-more`), its menu
 * (iOS action sheet `bs-*`, Android drop menu `menu-*`), the Edit sheet and
 * the Delete confirm. Returns the button and the overlays so the screen can
 * put the button in the PushBar (phone) or the hero pane (two panes).
 */
export function useCollectionAdmin(bs: BookSeriesDetailResponseType | undefined): {
  moreButton: (variant: 'bar' | 'pane') => ReactNode;
  overlays: ReactNode;
} {
  const navigation = useNavigation<Nav>();
  const android = useKitPlatform() === 'android';
  const { gate } = useOnlineGate();
  const handoff = useSheetHandoff();
  const [sheet, setSheet] = useState<'menu' | 'edit' | 'delete' | null>(null);
  const t = useTokens();

  if (!bs) return { moreButton: () => null, overlays: null };

  const close = () => setSheet(null);
  const after = (next: () => void) => {
    setSheet(null);
    handoff(next);
  };
  const toMatch = (mode: 'match' | 'add') =>
    after(() =>
      navigation.navigate('CollectionMatch', {
        mode,
        contentType: bs.contentType,
        bookSeriesId: bs.id,
      }),
    );
  const items = collectionMenuItems({
    onEdit: () => after(() => setSheet('edit')),
    onMatch: gate(() => toMatch('match')),
    onAdd: gate(() => toMatch('add')),
    onDelete: () => after(() => setSheet('delete')),
  });

  const moreButton = (variant: 'bar' | 'pane') =>
    variant === 'bar' ? (
      <BarIconButton
        testID="bs-more"
        icon={android ? MoreVertical : MoreHorizontal}
        label="Collection actions"
        onPress={() => setSheet('menu')}
      />
    ) : (
      <Pressable
        testID="bs-more"
        accessibilityRole="button"
        accessibilityLabel="Collection actions"
        onPress={() => setSheet('menu')}
        style={({ pressed }) => ({
          marginTop: 12,
          height: 44,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.elevated,
        })}
      >
        <MoreHorizontal size={18} color={t.text} />
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
          Manage collection
        </Text>
      </Pressable>
    );

  const overlays = (
    <>
      {android ? (
        <DropMenu
          open={sheet === 'menu'}
          onClose={close}
          groups={[items.slice(0, 3), items.slice(3)]}
        />
      ) : (
        <Sheet open={sheet === 'menu'} onClose={close} label="Collection actions" testID="bs-menu">
          <SheetHeader title={bs.name} onClose={close} />
          <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}>
            <ActionList testID="bs" items={items.slice(0, 3)} />
            <ActionList testID="bs" items={items.slice(3)} />
          </View>
        </Sheet>
      )}
      <EditCollectionSheet bs={bs} open={sheet === 'edit'} onClose={close} />
      <DeleteCollectionSheet
        bs={bs}
        open={sheet === 'delete'}
        onClose={close}
        onDeleted={() => navigation.popToTop()}
      />
    </>
  );
  return { moreButton, overlays };
}

function baseOf(bs: BookSeriesDetailResponseType): CollectionEdit {
  return { name: bs.name, description: bs.description ?? '', coverUrl: bs.coverUrl ?? '' };
}

/** Edit name, description and cover URL; PATCHes only what changed. */
export function EditCollectionSheet({
  bs,
  open,
  onClose,
}: {
  bs: BookSeriesDetailResponseType;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTokens();
  const { isTablet } = useLayout();
  const { gate } = useOnlineGate();
  const update = useUpdateBookSeries();
  const [v, setV] = useState<CollectionEdit>(() => baseOf(bs));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setV(baseOf(bs));
      setError(null);
    }
    // Reset only when the sheet opens, not on every refetch while editing.
  }, [open]);
  const patch = editPatch(baseOf(bs), v);
  const nameError = v.name.trim() === '' ? 'A name is required.' : undefined;
  const coverError = validCoverUrl(v.coverUrl) ? undefined : 'Use a full http(s) address.';
  const canSave = Object.keys(patch).length > 0 && !nameError && !coverError && !update.isPending;
  const save = gate(() => {
    if (!canSave) return;
    setError(null);
    update.mutate(
      { bookSeriesId: bs.id, patch },
      {
        onSuccess: () => {
          toast({ message: 'Collection saved', tone: 'ok' });
          onClose();
        },
        onError: (err) => reportWriteError(err, 'Couldn’t save the collection.', setError),
      },
    );
  });
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Edit collection"
      title="Edit collection"
      onDone={save}
      doneLabel="Save"
      doneDisabled={!canSave}
      avoidKeyboard
      testID="bs-edit-sheet"
    >
      <View style={{ paddingHorizontal: isTablet ? 0 : 20, paddingBottom: 12, gap: 14 }}>
        <TextField
          testID="bs-edit-name"
          label="Name"
          value={v.name}
          onChangeText={(name) => setV((c) => ({ ...c, name }))}
          maxLength={200}
          autoCapitalize="words"
          error={nameError}
        />
        <Field label="Description">
          <TextInput
            disableFullscreenUI
            testID="bs-edit-description"
            value={v.description}
            onChangeText={(description) => setV((c) => ({ ...c, description }))}
            multiline
            placeholder="Optional"
            placeholderTextColor={t.textMuted}
            accessibilityLabel="Description"
            style={{
              minHeight: 96,
              maxHeight: 180,
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: t.input,
              backgroundColor: t.sunken,
              textAlignVertical: 'top',
              fontFamily: fonts.sans.regular,
              fontSize: 15,
              color: t.text,
            }}
          />
        </Field>
        <TextField
          testID="bs-edit-cover"
          label="Cover URL"
          value={v.coverUrl}
          onChangeText={(coverUrl) => setV((c) => ({ ...c, coverUrl }))}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="https://"
          mono
          error={coverError}
          helper="Blank uses the first book's cover."
        />
        {error ? (
          <Text
            testID="bs-edit-error"
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}
        <Button
          testID="bs-edit-save"
          label="Save"
          disabled={!canSave}
          loading={update.isPending}
          onPress={save}
        />
      </View>
    </AdaptiveSheet>
  );
}

/** "Delete <name>? The N books stay in your library." */
export function DeleteCollectionSheet({
  bs,
  open,
  onClose,
  onDeleted,
}: {
  bs: BookSeriesDetailResponseType;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTokens();
  const { isTablet } = useLayout();
  const { gate } = useOnlineGate();
  const del = useDeleteBookSeries();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  const n = bs.memberCount;
  const confirm = gate(() => {
    setError(null);
    del.mutate(
      { bookSeriesId: bs.id },
      {
        onSuccess: () => {
          toast({ message: `Deleted ${bs.name}`, tone: 'ok' });
          onClose();
          onDeleted();
        },
        onError: (err) => reportWriteError(err, 'Couldn’t delete the collection.', setError),
      },
    );
  });
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Delete collection"
      title={`Delete ${bs.name}?`}
      sub={
        n > 0
          ? `The ${n} ${bookNoun(bs.contentType, n)} stay in your library. Titles grouped automatically won’t be grouped again.`
          : 'Nothing in your library changes.'
      }
      testID="bs-delete-sheet"
    >
      <View style={{ paddingHorizontal: isTablet ? 0 : 20, paddingBottom: 8, gap: 8 }}>
        {error ? (
          <Text
            testID="bs-delete-error"
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}
        <Button
          testID="bs-delete-confirm"
          label={del.isPending ? 'Deleting' : 'Delete collection'}
          variant="danger"
          size="lg"
          loading={del.isPending}
          onPress={confirm}
        />
      </View>
    </AdaptiveSheet>
  );
}
