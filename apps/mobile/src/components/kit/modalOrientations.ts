import type { ModalProps } from 'react-native';

/**
 * Every native `Modal` passes this as `supportedOrientations`. On iOS a Modal
 * defaults to portrait only, so opening a sheet on a landscape iPhone flipped
 * the whole app to portrait, and the device could not rotate while one was
 * open. The app itself supports all four (Info.plist).
 */
export const MODAL_ORIENTATIONS: NonNullable<ModalProps['supportedOrientations']> = [
  'portrait',
  'portrait-upside-down',
  'landscape-left',
  'landscape-right',
];
