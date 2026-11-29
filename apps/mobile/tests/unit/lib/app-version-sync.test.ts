import { readFileSync } from 'fs';
import { join } from 'path';
import { AppConfig } from '@/lib/appConfig';
import { hasVersion } from '@/lib/changelog';

// The app compares AppConfig.version with the server's version to decide
// whether to show "Update available". A stale constant (it sat at 1.0.0 while
// servers moved to 1.1.x) made every build show the row, so the four places
// that carry the version must agree, and the changelog must describe it.

const root = join(__dirname, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('app version is consistent', () => {
  const v = AppConfig.version;

  it('is plain semver', () => {
    expect(v).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('matches package.json', () => {
    expect(JSON.parse(read('package.json')).version).toBe(v);
  });

  it('matches the Android versionName', () => {
    expect(read('android/app/build.gradle')).toMatch(new RegExp(`versionName "${v}"`));
  });

  it('matches the iOS CFBundleShortVersionString', () => {
    expect(read('ios/Bookkeeprr/Info.plist')).toMatch(
      new RegExp(`<key>CFBundleShortVersionString</key>\\s*<string>${v}</string>`),
    );
  });

  it('has a changelog entry', () => {
    expect(hasVersion(v)).toBe(true);
  });
});
