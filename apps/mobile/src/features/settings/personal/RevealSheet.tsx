import { View } from 'react-native';
import { AdaptiveSheet, Button, CodeBox } from '@/components/kit';

/**
 * "Copy it now" sheet for a secret the server shows once (a new API key or
 * agent token). The value stays selectable and has a copy button; Done closes.
 */
export function RevealSheet({
  open,
  onClose,
  title,
  sub,
  value,
  copyLabel,
  testID,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub: string;
  value: string;
  copyLabel: string;
  testID: string;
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
      <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
        <CodeBox wrap value={value} copyLabel={copyLabel} testID={`${testID}-value`} />
        <Button testID={`${testID}-done`} label="Done" size="lg" onPress={onClose} />
      </View>
    </AdaptiveSheet>
  );
}
