import { Dimensions, Platform } from 'react-native';
import { BREAKPOINTS } from './breakpoints';

/**
 * Whether this physical device is a tablet, decided from the device and not
 * from the current window: an iPad (idiom) or an Android screen whose shortest
 * side is at least the tablet minimum with a tablet aspect. A near-square inner
 * screen (an unfolded foldable) and a phone are not tablets, however the window
 * is split or resized (Stage Manager, Split View, split-screen).
 */
export function isTabletDevice(): boolean {
  if (Platform.OS === 'ios') return Platform.isPad === true;
  const { width, height } = Dimensions.get('screen');
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  return short >= BREAKPOINTS.tabletMinShortSide && long / short > BREAKPOINTS.foldableMaxAspect;
}

/**
 * An iPhone (any iOS device that is not an iPad). A window of tablet size on one can
 * only be the iPhone Duo's open inner screen.
 */
export function isIPhone(): boolean {
  return Platform.OS === 'ios' && Platform.isPad !== true;
}
