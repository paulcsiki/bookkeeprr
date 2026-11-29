import {
  UserRound,
  ShieldCheck,
  MonitorSmartphone,
  KeyRound,
  Bot,
  Palette,
  Bell,
  type LucideIcon,
} from 'lucide-react';

export type AccountNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

/** Left-rail nav for the account pages. Order = display order. */
export const ACCOUNT_NAV: AccountNavItem[] = [
  { href: '/account/profile', label: 'Profile', icon: UserRound },
  { href: '/account/security', label: 'Sign-in & security', icon: ShieldCheck },
  { href: '/account/devices', label: 'Devices', icon: MonitorSmartphone },
  { href: '/account/notifications', label: 'Notifications', icon: Bell },
  { href: '/account/api-keys', label: 'API keys', icon: KeyRound },
  { href: '/account/ai-agents', label: 'AI agents', icon: Bot },
  { href: '/account/appearance', label: 'Appearance', icon: Palette },
];

/** Flat href → label lookup for breadcrumbs / titles. */
export const ACCOUNT_LABELS: Record<string, string> = Object.fromEntries(
  ACCOUNT_NAV.map((i) => [i.href, i.label]),
);
