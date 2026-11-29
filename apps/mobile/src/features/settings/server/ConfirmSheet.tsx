import { View } from 'react-native';
import { AdaptiveSheet, Button } from '@/components/kit';

/**
 * A destructive confirm in a sheet (design `Confirm`): title, one line of
 * consequence and a solid red action. Used for turning things off, deleting
 * and regenerating, so one tap never does damage. testIDs: `${testID}` (the
 * sheet) and `${testID}-confirm` (the action).
 */
export function ConfirmSheet({
  open,
  title,
  sub,
  action,
  busy,
  disabled,
  onClose,
  onConfirm,
  testID = 'confirm-sheet',
}: {
  open: boolean;
  title: string;
  sub: string;
  action: string;
  busy?: boolean | undefined;
  disabled?: boolean | undefined;
  onClose: () => void;
  onConfirm: () => void;
  testID?: string | undefined;
}) {
  return (
    <AdaptiveSheet
      testID={testID}
      open={open}
      onClose={onClose}
      label={title}
      title={title}
      sub={sub}
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
        <Button
          testID={`${testID}-confirm`}
          label={action}
          variant="danger"
          size="lg"
          loading={!!busy}
          disabled={!!disabled}
          onPress={onConfirm}
        />
      </View>
    </AdaptiveSheet>
  );
}
