// A short, human name for this device ("iPhone", "iPad", "Google Pixel 8"),
// sent when the app pairs so the web shows who scanned the code and labels the
// token in Account > Devices > Paired phones. No native module needed: RN's
// Platform constants carry the iOS idiom and the Android make/model.

import { Platform } from 'react-native';

const MAX = 60;

export function deviceLabel(): string {
  const c = (Platform.constants ?? {}) as Record<string, unknown>;
  if (Platform.OS === 'ios') {
    return c.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone';
  }
  if (Platform.OS === 'android') {
    const brand = typeof c.Manufacturer === 'string' ? c.Manufacturer.trim() : '';
    const model = typeof c.Model === 'string' ? c.Model.trim() : '';
    const pretty = brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : '';
    // Many models already start with the brand ("Pixel 8" vs "SM-S911B").
    const name =
      model && pretty && !model.toLowerCase().startsWith(pretty.toLowerCase())
        ? `${pretty} ${model}`
        : model || pretty;
    return (name || 'Android phone').slice(0, MAX);
  }
  return 'Phone';
}
