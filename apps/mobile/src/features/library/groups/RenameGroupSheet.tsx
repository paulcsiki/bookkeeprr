import { useEffect, useState } from 'react';
import { misplacedFilesOf } from '@/api/schemas';
import { promptRenameFiles } from '@/features/library/renamePrompt';
import { toast } from '@/components/kit';
import { useGroupMutations, useLibraryGroups } from '@/api/hooks';
import { groupErrorMessage } from './errors';
import { GroupNameSheet } from './GroupNameSheet';
import { childrenOf, displayPath, type GroupNode } from './lib';

interface Props {
  group: GroupNode | null;
  visible: boolean;
  onClose: () => void;
}

/** "Rename group" sheet, prefilled with the current name. */
export function RenameGroupSheet({ group: target, visible, onClose }: Props) {
  // Keep the last group while the sheet animates closed after the parent clears it.
  const [last, setLast] = useState<GroupNode | null>(target);
  useEffect(() => {
    if (target) setLast(target);
  }, [target]);
  const group = target ?? last;
  const { renameGroup } = useGroupMutations();
  const groups = useLibraryGroups().data?.groups ?? [];
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) setError(null);
  }, [visible, target]);

  if (group === null) return null;
  const parentPath = displayPath(groups, group.parentId);
  return (
    <GroupNameSheet
      open={visible}
      testID="rename-group"
      title="Rename group"
      context={`In ${parentPath || 'Library root'}`}
      cta="Rename"
      busyLabel="Renaming..."
      initial={group.name}
      busy={renameGroup.isPending}
      serverError={error}
      taken={(n) =>
        childrenOf(groups, group.parentId).some(
          (g) => g.id !== group.id && g.name.toLowerCase() === n.toLowerCase(),
        )
      }
      onClose={onClose}
      onSubmit={(name) => {
        setError(null);
        renameGroup.mutate(
          { id: group.id, name },
          {
            onSuccess: (raw) => {
              toast({ message: `Renamed to "${name}"`, tone: 'ok' });
              promptRenameFiles(misplacedFilesOf(raw), { kind: 'all' });
              onClose();
            },
            onError: (e) =>
              setError(groupErrorMessage(e, "Couldn't rename the group. Check the server.")),
          },
        );
      }}
    />
  );
}
