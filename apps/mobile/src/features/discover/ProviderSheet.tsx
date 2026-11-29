import { Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Sheet, SheetHeader } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import { TYPE_TAB, type ProviderOption } from './model';

/**
 * Provider filter (mock "Source" sheet): All sources + every metadata provider
 * of the selected type. One that is off, needs a key or is down is disabled
 * with its reason. Picking one closes the sheet.
 */
export function ProviderSheet({
  open,
  onClose,
  type,
  options,
  value,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  type: ContentType;
  options: readonly ProviderOption[];
  value: string;
  onChange: (provider: string) => void;
}) {
  const t = useTokens();
  const all: ProviderOption = { id: 'all', name: 'All sources', reason: null };
  return (
    <Sheet open={open} onClose={onClose} label="Source" testID="discover-provider-sheet">
      <SheetHeader title={`${TYPE_TAB[type]} sources`} onClose={onClose} />
      <View
        accessibilityRole="radiogroup"
        style={{
          marginHorizontal: 20,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.elevated,
          overflow: 'hidden',
        }}
      >
        {[all, ...options].map((p, i) => {
          const off = p.reason !== null;
          const on = value === p.id;
          return (
            <Pressable
              key={p.id}
              testID={`discover-provider-${p.id}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: off }}
              disabled={off}
              onPress={() => {
                onChange(p.id);
                onClose();
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 52,
                paddingHorizontal: 14,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: t.border,
                opacity: off ? 0.45 : 1,
                backgroundColor: pressed ? t.hover : t.elevated,
              })}
            >
              <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}>
                {p.name}
              </Text>
              {off ? (
                <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
                  {p.reason}
                </Text>
              ) : null}
              {on ? <Check size={18} color={t.primary} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: 8 }} />
    </Sheet>
  );
}
