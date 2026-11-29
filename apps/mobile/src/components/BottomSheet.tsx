import { View, Pressable, type ViewStyle } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useModalSidePadding } from '@/components/SideInsets';
import type { ReactNode } from 'react';

interface Props {
  testID?: string;
  onDismiss: () => void;
  children: ReactNode;
  contentStyle?: ViewStyle;
}

// Static sheet body for callers that own their own <Modal>. New code should use
// the animated `Sheet` from '@/components/kit' (drag-to-dismiss, scrim fade).
export function BottomSheet({ testID, onDismiss, children, contentStyle }: Props) {
  const t = useTokens();
  const sides = useModalSidePadding();
  return (
    <View testID={testID} style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable
        testID={testID ? `${testID}-scrim` : undefined}
        accessibilityLabel="Dismiss"
        onPress={onDismiss}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: t.scrim,
        }}
      />
      <View
        style={[
          {
            backgroundColor: t.surface,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderTopWidth: 1,
            borderColor: t.border,
            paddingTop: 8,
            paddingBottom: 28,
          },
          sides,
          contentStyle,
        ]}
      >
        <View
          style={{
            alignSelf: 'center',
            width: 40,
            height: 6,
            borderRadius: 999,
            backgroundColor: t.elevated2,
            marginTop: 6,
            marginBottom: 10,
          }}
        />
        {children}
      </View>
    </View>
  );
}
