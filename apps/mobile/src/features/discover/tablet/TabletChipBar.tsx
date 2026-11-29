import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check, ChevronDown, Filter, Globe } from 'lucide-react-native';
import { Chip, ContextMenu, toast, usePopoverAnchor, type MenuItem } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import {
  DISCOVER_TYPES,
  providerName,
  TYPE_TAB,
  type ProviderOption,
} from '@/features/discover/model';

/** Menu rows for the source filter: All sources + the providers serving the type. */
export function sourceMenuItems(
  options: readonly ProviderOption[],
  value: string,
  onPick: (id: string) => void,
): MenuItem[] {
  const all: ProviderOption = { id: 'all', name: 'All sources', reason: null };
  return [all, ...options].map((p) => ({
    id: `provider-${p.id}`,
    icon: value === p.id ? Check : Globe,
    label: p.name,
    ...(p.reason ? { hint: p.reason } : null),
    onPress: () => (p.reason ? toast({ message: `${p.name} is ${p.reason}.` }) : onPick(p.id)),
  }));
}

/**
 * Tablet Discover chip bar (design: sticky under the header): the five type
 * chips (iPad: a type swatch, Android: a check when selected) and the source
 * filter pill "All sources v" opening a menu under it. Off / needs-key / down
 * sources are listed with their reason and do not select.
 * testIDs: `discover-type-<type>`, `discover-provider`, `ctx-provider-<id>`.
 */
export function TabletChipBar({
  type,
  onType,
  provider,
  options,
  onProvider,
  providerLabel,
  gate,
}: {
  type: ContentType;
  onType: (t: ContentType) => void;
  provider: string;
  options: readonly ProviderOption[];
  onProvider: (id: string) => void;
  providerLabel: string;
  gate: (fn: () => void) => () => void;
}) {
  const t = useTokens();
  const menu = usePopoverAnchor();
  const active = provider !== 'all';
  const at =
    menu.open && menu.anchor
      ? { x: menu.anchor.x + menu.anchor.width - 260, y: menu.anchor.y + menu.anchor.height + 6 }
      : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 6, paddingRight: 24 }}
      >
        {DISCOVER_TYPES.map((ct) => (
          <Chip
            key={ct}
            testID={`discover-type-${ct}`}
            active={type === ct}
            dot={t[ct]}
            onPress={() => onType(ct)}
          >
            {TYPE_TAB[ct]}
          </Chip>
        ))}
      </ScrollView>
      <Pressable
        ref={menu.ref}
        testID="discover-provider"
        accessibilityRole="button"
        accessibilityLabel={`Source: ${providerLabel}`}
        onPress={gate(menu.openFor)}
        style={{
          height: 40,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 14,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: active ? t.primary : t.border,
          backgroundColor: active ? t.primary : t.elevated,
        }}
      >
        <Filter size={16} color={active ? t.primaryFg : t.text} />
        <Text
          style={{
            fontFamily: fonts.sans.medium,
            fontSize: 14,
            color: active ? t.primaryFg : t.text,
          }}
        >
          {providerLabel}
        </Text>
        <ChevronDown size={16} color={active ? t.primaryFg : t.textMuted} />
      </Pressable>
      <ContextMenu
        at={at}
        onClose={menu.close}
        title={`${TYPE_TAB[type]} sources`}
        groups={[sourceMenuItems(options, provider, onProvider)]}
      />
    </View>
  );
}

export { providerName };
