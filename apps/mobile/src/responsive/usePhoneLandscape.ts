import { useWindowDimensions } from 'react-native';
import { classFor } from './breakpoints';

/** A phone-class window that is wider than tall (a phone turned sideways). */
export function isPhoneLandscape(width: number, height: number): boolean {
  return width > height && classFor(width, height) === 'phone';
}

/**
 * True on a phone turned to landscape. Tablets and unfolded foldables never
 * report it (their layouts own their own chrome), and the e2e force flag does
 * not change it.
 */
export function usePhoneLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return isPhoneLandscape(width, height);
}
