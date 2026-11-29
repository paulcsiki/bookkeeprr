/**
 * Jest never builds native code, so a react-native-reanimated / worklets /
 * React Native version mismatch only surfaced in the Android and iOS CI
 * builds (reanimated's assertMinimalReactNativeVersionTask). These tests apply
 * the same compatibility tables the native build checks read, so a dependency
 * upgrade that breaks the pairing fails here first. See
 * docs/dependency-notes.md.
 */

type CompatTable = Record<string, Record<string, string[]>>;

/* eslint-disable @typescript-eslint/no-require-imports */
const rnVersion: string = require('react-native/package.json').version;
const reanimatedVersion: string = require('react-native-reanimated/package.json').version;
const workletsVersion: string = require('react-native-worklets/package.json').version;
const reanimatedCompat: {
  fabric: CompatTable;
} = require('react-native-reanimated/compatibility.json');
const workletsCompat: CompatTable = require('react-native-worklets/compatibility.json');
/* eslint-enable @typescript-eslint/no-require-imports */

function minor(version: string): string {
  return version.split('.').slice(0, 2).join('.');
}

/** Find the table row whose key ("4.6.x", "0.12.x", "3.6.x - 3.8.x") covers `version`. */
function rowFor(table: Record<string, Record<string, string[]>>, version: string) {
  const [maj, min] = version.split('.').map(Number);
  for (const [key, row] of Object.entries(table)) {
    if (key === 'nightly') continue;
    const bounds = key.split(' - ').map((part) => part.replace(/\.x$/, '').split('.').map(Number));
    const lo = bounds[0]!;
    const hi = bounds[bounds.length - 1]!;
    const n = maj! * 1000 + min!;
    if (n >= lo[0]! * 1000 + lo[1]! && n <= hi[0]! * 1000 + hi[1]!) return row;
  }
  return undefined;
}

describe('native module compatibility', () => {
  it(`react-native-reanimated ${reanimatedVersion} supports React Native ${rnVersion} and worklets ${workletsVersion}`, () => {
    const row = rowFor(reanimatedCompat.fabric, reanimatedVersion);
    expect(row).toBeDefined();
    expect(row!['react-native']).toContain(minor(rnVersion));
    expect(row!['react-native-worklets']).toContain(`${minor(workletsVersion)}.x`);
  });

  it(`react-native-worklets ${workletsVersion} supports React Native ${rnVersion}`, () => {
    const row = rowFor(workletsCompat, workletsVersion);
    expect(row).toBeDefined();
    expect(row!['react-native']).toContain(minor(rnVersion));
  });
});
