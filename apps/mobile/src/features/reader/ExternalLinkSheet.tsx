import { Linking, Text, View } from 'react-native';
import { AdaptiveSheet, Button } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/**
 * Confirm before a link in a book leaves the app: shows the full address and
 * opens it in the system browser only on "Open in browser". The reader never
 * loads it itself. testIDs: `reader-link-sheet`, `reader-link-url`,
 * `reader-link-open`, `reader-link-cancel`.
 */
export function ExternalLinkSheet({ url, onClose }: { url: string | null; onClose: () => void }) {
  const t = useTokens();
  return (
    <AdaptiveSheet
      testID="reader-link-sheet"
      open={url !== null}
      onClose={onClose}
      label="Open this link?"
      title="Open this link?"
      sub="It opens in your browser, outside the app."
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 12 }}>
        <Text
          testID="reader-link-url"
          selectable
          numberOfLines={4}
          style={{ fontFamily: fonts.mono.regular, fontSize: 13, color: t.text }}
        >
          {url ?? ''}
        </Text>
        <Button
          testID="reader-link-open"
          label="Open in browser"
          size="lg"
          onPress={() => {
            if (url) void Linking.openURL(url).catch(() => undefined);
            onClose();
          }}
        />
        <Button
          testID="reader-link-cancel"
          label="Cancel"
          variant="secondary"
          size="lg"
          onPress={onClose}
        />
      </View>
    </AdaptiveSheet>
  );
}
