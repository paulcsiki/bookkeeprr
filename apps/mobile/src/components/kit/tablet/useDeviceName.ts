import { useKitPlatform } from '../platform';
import { useLayout } from '@/responsive/useLayout';
import { isTabletDevice } from '@/responsive/deviceKind';

/**
 * Whether copy should call this device a tablet. Decided from the device: on iOS
 * only the iPad idiom counts (a wide window on an iPhone is the Duo's inner screen,
 * never an iPad, and the window class lags the hinge on a cold start); on Android
 * the screen size decides, with a tablet-class window as a second vote.
 */
export function useIsTabletDevice(): boolean {
  const ios = useKitPlatform() === 'ios';
  const { class: cls } = useLayout();
  if (ios) return isTabletDevice();
  return cls === 'tablet' || isTabletDevice();
}

/**
 * How copy refers to this device, by platform and form: "this iPad" / "this tablet"
 * on tablets, "this iPhone" on every iPhone (the iPhone Duo included, folded or
 * open), "this phone" on an Android phone or foldable. One source for
 * `useDeviceName` and `useDeviceNoun`, so a page says the same thing on both
 * screens of a foldable and on every iPhone.
 */
export function useDeviceNoun(): string {
  const ios = useKitPlatform() === 'ios';
  if (useIsTabletDevice()) return ios ? 'this iPad' : 'this tablet';
  return ios ? 'this iPhone' : 'this phone';
}

/** Same words as `useDeviceNoun` (kept for the tablet-shell call sites). */
export function useDeviceName(): string {
  return useDeviceNoun();
}

/** "this iPad" -> "This iPad", for a noun that starts a sentence. */
export function deviceNounTitle(noun: string): string {
  return noun.charAt(0).toUpperCase() + noun.slice(1);
}
