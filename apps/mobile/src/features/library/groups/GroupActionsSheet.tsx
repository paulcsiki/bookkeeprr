import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { FolderPlus, Pencil, Trash2 } from 'lucide-react-native';
import {
  ActionList,
  DropMenu,
  Sheet,
  SheetHeader,
  useKitPlatform,
  type MenuItem,
} from '@/components/kit';
import type { GroupNode } from './lib';

interface Props {
  group: GroupNode | null;
  visible: boolean;
  onClose: () => void;
  onRename: () => void;
  onNewSubgroup: () => void;
  onDelete: () => void;
}

/**
 * Group actions (long-press a group, or the group header's More button):
 * Rename, New subgroup, then Delete group. iOS: a sheet with two action
 * blocks (`group-action-*`); Android (M3): an anchored overflow `DropMenu`
 * (`menu-*`). The group routes are admin-only, so callers only open this for
 * admins.
 */
export function GroupActionsSheet({
  group: target,
  visible,
  onClose,
  onRename,
  onNewSubgroup,
  onDelete,
}: Props) {
  const android = useKitPlatform() === 'android';
  const [last, setLast] = useState<GroupNode | null>(target);
  useEffect(() => {
    if (target) setLast(target);
  }, [target]);
  const group = target ?? last;

  const main: MenuItem[] = [
    { icon: Pencil, label: 'Rename', id: 'rename', onPress: onRename },
    { icon: FolderPlus, label: 'New subgroup', id: 'subgroup', onPress: onNewSubgroup },
  ];
  const danger: MenuItem[] = [
    { icon: Trash2, label: 'Delete group', id: 'delete', danger: true, onPress: onDelete },
  ];

  if (android) return <DropMenu open={visible} onClose={onClose} groups={[main, danger]} />;
  return (
    <Sheet open={visible} onClose={onClose} label="Group actions" testID="group-actions-sheet">
      <SheetHeader title={group?.name ?? 'Group'} onClose={onClose} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}>
        <ActionList testID="group-action" items={main} />
        <ActionList testID="group-action" items={danger} />
      </View>
    </Sheet>
  );
}
