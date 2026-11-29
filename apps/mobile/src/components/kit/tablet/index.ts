// Tablet kit (tkit in the MagicPath tablet designs), layered on the phone kit.

export { useOverlayTransition } from './useOverlayTransition';
export { deviceNounTitle, useDeviceName, useDeviceNoun, useIsTabletDevice } from './useDeviceName';
export {
  TabletSheet,
  AdaptiveSheet,
  SIDE_SHEET_WIDTH,
  SIDE_SHEET_WIDE,
  FORM_SHEET_WIDTH,
  FORM_SHEET_WIDE,
  type TabletSheetProps,
  type AdaptiveSheetProps,
} from './TabletSheet';
export {
  TabletPopover,
  usePopoverAnchor,
  placePopover,
  POPOVER_WIDTH,
  type Rect,
} from './TabletPopover';
export { ContextMenu, useContextMenu, placeMenu, CTX_LONG_PRESS_MS } from './ContextMenu';
export { TabletDialog } from './TabletDialog';
export { toastUndo, UNDO_TOAST_MS } from './toastUndo';
