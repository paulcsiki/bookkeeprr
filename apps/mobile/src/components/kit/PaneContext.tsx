import { createContext, useContext, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useNavigationState } from '@react-navigation/native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { BackButton } from './NavButtons';
import { useKitPlatform } from './platform';
import { useShellInsets } from './ShellInsets';

/**
 * How a page hosted by a tablet layout presents itself (tablet settings).
 *   pane    the page fills the trailing pane of a master-detail split: `Screen`
 *           draws a `PaneHeader` (title, back below the pane root, actions)
 *           instead of a push bar and large title, and centres its content.
 *   column  the page is a pushed screen on a wide window: the usual push bar
 *           and title, but the content is a centred readable column.
 * `maxWidth` is the content column width. Outside a provider (phones, other
 * tablet screens) pages render exactly as before.
 */
export interface PaneInfo {
  kind: 'pane' | 'column';
  maxWidth: number;
}

/** Content column of a settings page, and of the full-height Logs panel. */
export const PANE_WIDTH = 680;
export const PANE_WIDTH_WIDE = 900;
/** Horizontal gutter of the pane header and content. */
export const PANE_GUTTER = 24;

const Ctx = createContext<PaneInfo | null>(null);

export function PaneProvider({ value, children }: { value: PaneInfo; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePane(): PaneInfo | null {
  return useContext(Ctx);
}

/**
 * Header of a page in a master-detail pane (tkit settings `header`): the page
 * title (iPad 28px display / Android 22px regular), a back button when the page
 * sits above the pane's root, and the page's own actions at the trailing end.
 * Must render inside the pane's navigator (it reads the stack depth).
 * testIDs: `pane-header`, `pane-header-title`, `back-button`.
 */
export function PaneHeader({
  title,
  backLabel,
  onBack,
  actions,
}: {
  title: string;
  backLabel: string;
  onBack: () => void;
  actions?: ReactNode | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const { trailing } = useShellInsets();
  const nested = useNavigationState((s) => s.index > 0);
  return (
    <View
      testID="pane-header"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 52,
        paddingHorizontal: PANE_GUTTER,
        paddingBottom: 8,
        paddingTop: 4,
        paddingRight: PANE_GUTTER + (android ? trailing : 0),
      }}
    >
      {nested ? <BackButton onBack={onBack} label={`Back to ${backLabel}`} /> : null}
      <Text
        testID="pane-header-title"
        accessibilityRole="header"
        numberOfLines={1}
        style={{
          flex: 1,
          minWidth: 0,
          paddingLeft: nested ? 4 : 0,
          color: t.text,
          ...(android
            ? { fontFamily: fonts.sans.regular, fontSize: 22, lineHeight: 28 }
            : {
                fontFamily: fonts.display.semibold,
                fontSize: 28,
                lineHeight: 33,
                letterSpacing: -0.56,
              }),
        }}
      >
        {title}
      </Text>
      {actions ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{actions}</View>
      ) : null}
    </View>
  );
}
