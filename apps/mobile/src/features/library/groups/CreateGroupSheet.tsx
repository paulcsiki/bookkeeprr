import { useEffect, useState } from 'react';
import { toast } from '@/components/kit';
import { useGroupMutations } from '@/api/hooks';
import { LibraryGroup } from '@/api/schemas';
import { groupErrorMessage } from './errors';
import { GroupNameSheet } from './GroupNameSheet';
import { childrenOf, displayPath, type GroupNode } from './lib';

interface Props {
  visible: boolean;
  /** Where the new group lands: null = library root, otherwise the parent group. */
  parentId: number | null;
  groups: GroupNode[];
  onClose: () => void;
  /** Fires with the created group (the Move sheet selects it). */
  onCreated?: ((group: { id: number; name: string }) => void) | undefined;
}

/**
 * "New group" sheet: the Library More menu, a group's "New subgroup" and the
 * Move sheet's "New group" all land here; only `parentId` differs.
 */
export function CreateGroupSheet({ visible, parentId, groups, onClose, onCreated }: Props) {
  const { createGroup } = useGroupMutations();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) setError(null);
  }, [visible]);

  const where = displayPath(groups, parentId);
  return (
    <GroupNameSheet
      open={visible}
      testID="create-group"
      title={parentId === null ? 'New group' : 'New subgroup'}
      context={`In ${where || 'Library root'}`}
      cta="Create"
      busyLabel="Creating..."
      initial=""
      busy={createGroup.isPending}
      serverError={error}
      taken={(n) =>
        childrenOf(groups, parentId).some((g) => g.name.toLowerCase() === n.toLowerCase())
      }
      onClose={onClose}
      onSubmit={(name) => {
        setError(null);
        createGroup.mutate(
          { name, parentId },
          {
            onSuccess: (raw) => {
              const parsed = LibraryGroup.safeParse(raw);
              if (parsed.success) onCreated?.({ id: parsed.data.id, name: parsed.data.name });
              toast({ message: `Created "${name}"`, tone: 'ok' });
              onClose();
            },
            onError: (e) =>
              setError(groupErrorMessage(e, "Couldn't create the group. Check the server.")),
          },
        );
      }}
    />
  );
}
