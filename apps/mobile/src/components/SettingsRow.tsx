import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react-native';
import { ListRow } from './kit/ListRow';

interface Props {
  icon: LucideIcon;
  name: string;
  sub?: string;
  value?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  testID?: string;
  last?: boolean;
}

// Back-compat settings row; renders the redesign `ListRow` (32px icon tile,
// 15.5px label, chevron when pressable). New code should use `ListRow` from
// '@/components/kit' directly (tints, badges, danger, disabled reasons).
export function SettingsRow({ icon, name, sub, value, trailing, onPress, testID, last }: Props) {
  return (
    <ListRow
      icon={icon}
      label={name}
      sub={sub}
      value={value}
      trailing={trailing}
      onPress={onPress}
      testID={testID}
      last={last}
    />
  );
}
