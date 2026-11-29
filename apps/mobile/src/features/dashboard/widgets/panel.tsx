import { createContext, useContext, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { Card, CardHeader } from '@/components/kit';

/**
 * What a dashboard widget needs to know about the panel it sits in (the
 * tablet "container query"): whether it is the tablet layout, whether it
 * shares a fixed-height row with another widget (header pinned, body
 * scrolls), and the card's own width.
 */
export type WidgetPanel = { tablet: boolean; paired: boolean; width: number | null };

const PHONE: WidgetPanel = { tablet: false, paired: false, width: null };
const PanelContext = createContext<WidgetPanel>(PHONE);

export const WidgetPanelProvider = PanelContext.Provider;
export const useWidgetPanel = (): WidgetPanel => useContext(PanelContext);

/** Card width from which the four stat tiles share one row (design: 620). */
export const STAT_ROW_MIN_WIDTH = 620;
/** Container width from which Continue reading shows the hero and the shelf side by side. */
export const HERO_ROW_MIN_WIDTH = 700;

/**
 * A dashboard card with its header. Phone: the kit `Card` + `CardHeader`
 * (unchanged). Tablet: 20px padding; in a paired row the card fills the row's
 * fixed height with the header pinned and the body in a nested scroll view.
 */
export function WidgetCard({
  testID,
  icon,
  title,
  sub,
  action,
  iconColor,
  children,
}: {
  testID: string;
  icon: LucideIcon;
  title: string;
  sub?: string | undefined;
  action?: ReactNode | undefined;
  iconColor?: string | undefined;
  children: ReactNode;
}) {
  const t = useTokens();
  const panel = useWidgetPanel();
  const header = (
    <CardHeader icon={icon} title={title} sub={sub} action={action} iconColor={iconColor} />
  );
  if (!panel.tablet) {
    return (
      <Card testID={testID}>
        {header}
        {children}
      </Card>
    );
  }
  if (!panel.paired) {
    return (
      <Card testID={testID} style={{ padding: 20 }}>
        {header}
        {children}
      </Card>
    );
  }
  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        minHeight: 0,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        overflow: 'hidden',
      }}
    >
      <View style={{ paddingHorizontal: 20, paddingTop: 20, backgroundColor: t.surface }}>
        {header}
      </View>
      <ScrollView
        testID={`${testID}-scroll`}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
      >
        {children}
      </ScrollView>
    </View>
  );
}
