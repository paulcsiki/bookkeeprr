// The mobile redesign kit: one import path for every shared primitive the
// MagicPath mobile designs use.
// New kit primitives live in this folder; restyled pre-existing components
// stay in src/components and are re-exported here.

export { KitPlatformProvider, useKitPlatform, type KitPlatform } from './platform';
export { Glass } from './Glass';

// Scaffold + navigation
export {
  Screen,
  LargeTitle,
  CompactTitleBar,
  useScrolled,
  TAB_BAR_CLEARANCE,
  useBottomClearance,
  SCREEN_GUTTER,
  LARGE_TITLE_SCROLL,
} from './Screen';
export { PushBar } from './PushBar';
export {
  PaneProvider,
  PaneHeader,
  usePane,
  PANE_WIDTH,
  PANE_WIDTH_WIDE,
  PANE_GUTTER,
  type PaneInfo,
} from './PaneContext';
export {
  TabBarInsetProvider,
  useTabBarInset,
  iosTabBarOverlay,
  type TabBarInset,
} from './TabBarInset';
export {
  ShellInsetsProvider,
  useShellInsets,
  SHELL_TRAILING_ANDROID,
  type ShellInsets,
} from './ShellInsets';
export { BackButton, BarIconButton } from './NavButtons';
export { TabBar, KIT_TABS, type KitTab, type TabDef } from './TabBar';
export {
  ActivityButton,
  SearchBarButton,
  activityLabel,
  type ActivityState,
} from './HeaderControls';

// Surfaces + content
export { Card, CardHeader, SeeAll, Section, Eyebrow } from './Card';
export { ListGroup, ListRow, type ListRowTint } from './ListRow';
export { TypePill, TYPE_NAME, TYPE_SHORT, typeColor } from './TypePill';
export { Badge, DotLabel, badgeColors, type BadgeTone } from './Badge';
export { ProgressBar } from './ProgressBar';
export { Banner, OfflineBanner, type BannerTone } from './Banner';

// Controls
export { Segmented, type SegmentedOption } from './Segmented';
export { Field, SwitchRow, Stepper, SaveBar } from './Form';
export {
  Lead,
  NumberStepper,
  SecretField,
  TestButton,
  TypeChips,
  CodeBox,
  RowAction,
  FloatingBar,
  useDirty,
  CONTENT_TYPES,
  TYPE_PLURAL,
  type TestStatus,
} from './SettingsControls';
export { SwipeRow } from './SwipeRow';
export { SelectionBar } from './SelectionBar';
export { Fab } from './Fab';
export { SearchField } from './SearchField';

// Overlays
export { Sheet, SheetHeader, SHEET_HANDOFF_MS, sheetListStyle, useSheetHandoff } from './Sheet';
export { ActionList, DropMenu, type MenuItem } from './Menu';
export { menuAccessibilityProps } from './menuA11y';

// Tablet kit (tablet and unfolded layouts; see ./tablet).
export {
  TabletSheet,
  AdaptiveSheet,
  TabletPopover,
  usePopoverAnchor,
  placePopover,
  ContextMenu,
  useContextMenu,
  TabletDialog,
  toastUndo,
  useDeviceName,
  useDeviceNoun,
  useIsTabletDevice,
  deviceNounTitle,
  CTX_LONG_PRESS_MS,
  type TabletSheetProps,
  type AdaptiveSheetProps,
  type Rect,
} from './tablet';

// Restyled pre-existing components (APIs unchanged, extended).
export { Button, type ButtonVariant, type ButtonSize } from '../Button';
export { Toggle } from '../Toggle';
export { Chip, ChipRow, InfoChip } from '../Chip';
export { Cover } from '../Cover';
export { EmptyState, type EmptyStateVariant } from '../EmptyState';
export { Skeleton, type SkeletonVariant } from '../Skeleton';
export { IconButton } from '../IconButton';
export { TextField } from '../TextField';
export { Avatar } from '../Avatar';
export { Spinner } from '../Spinner';
export { ToastHost, TOAST_BOTTOM } from '../ToastHost';
export { toast } from '@/state/toastStore';
export { Ring } from '../Ring';
export { Donut } from '../Donut';
export { PinnedFooter } from './PinnedFooter';
