import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * User-visible copy names the device through useDeviceName / useDeviceNoun, never
 * a literal "this phone" / "this iPhone": an iPad in Slide Over or a narrow
 * Split View is a phone-class WINDOW on a tablet DEVICE. The few literals that
 * stay are listed here with the reason.
 */
const ALLOWED: Record<string, string> = {
  'components/kit/tablet/useDeviceName.ts': 'the one place that decides the noun',
  'features/library/cardStatus.ts': 'default parameter; callers pass the noun',
  'features/library/SeriesActionsSheet.tsx': 'default parameter; the sheet passes the noun',
  'features/series/sheets.tsx': 'default parameter; the detail screen passes the noun',
  'features/reader/SaveDot.tsx': 'default parameter; the reader passes the noun',
  'features/settings/settings-nav.tsx': 'nav group key, relabelled by the hub',
  'features/settings/SettingsHomeContent.tsx': 'compares against the nav group key',
  'features/settings/account/useSignOutEverywhere.ts': 'compares against the noun',
  'features/calendar/SubscribeSheet.tsx': 'else branch of a tablet-device check',
  'features/downloads/parts.tsx': 'else branch of a tablet-device check',
  'auth/native-sign-in.ts': 'pre-auth network hint, not tablet-aware',
};

const SRC = join(__dirname, '../../../../src');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe('device wording', () => {
  it('has no literal "this phone" / "this iPhone" in user-visible strings', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const rel = file.slice(SRC.length + 1);
      if (ALLOWED[rel]) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const code = line.trim();
          if (/^(\/\/|\/\*|\*)/.test(code)) return;
          if (/\b(this (phone|iPhone)|your phone|the phone|phone's|on phone)\b/.test(code.replace(/\/\/.*$/, ''))) {
            offenders.push(`${rel}:${i + 1}: ${code.slice(0, 100)}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });
});
