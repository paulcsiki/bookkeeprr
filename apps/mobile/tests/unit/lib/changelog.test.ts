import { readFileSync } from 'fs';
import { join } from 'path';
import { loadChangelog, getVersionEntry, hasVersion } from '@/lib/changelog';

describe('changelog accessor', () => {
  it('loads the bundled changelog', () => {
    const c = loadChangelog();
    expect(c.versions.length).toBeGreaterThan(0);
  });

  it('every entry has version, date, summary, sections', () => {
    for (const v of loadChangelog().versions) {
      expect(v.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(v.date).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
      expect(v.summary.length).toBeGreaterThan(0);
      expect(v.sections.length).toBeGreaterThan(0);
      for (const s of v.sections) {
        expect(['feat', 'fix', 'perf', 'break']).toContain(s.kind);
        expect(s.label.length).toBeGreaterThan(0);
        expect(s.items.length).toBeGreaterThan(0);
      }
    }
  });

  it('getVersionEntry returns matching version', () => {
    const v = getVersionEntry('1.0.0');
    expect(v?.version).toBe('1.0.0');
  });

  it('getVersionEntry returns undefined for unknown', () => {
    expect(getVersionEntry('99.99.99')).toBeUndefined();
  });

  it('hasVersion reflects presence', () => {
    expect(hasVersion('1.0.0')).toBe(true);
    expect(hasVersion('99.99.99')).toBe(false);
  });
});

describe('mobile CHANGELOG.md parity', () => {
  it('lists the same versions and dates as the bundled changelog, newest first', () => {
    const md = readFileSync(join(__dirname, '..', '..', '..', 'CHANGELOG.md'), 'utf8');
    const mdEntries = [...md.matchAll(/^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})\b/gm)].map(
      (m) => ({ version: m[1], date: m[2]!.replace(/-/g, '.') }),
    );
    const jsonEntries = loadChangelog().versions.map((v) => ({ version: v.version, date: v.date }));
    expect(mdEntries).toEqual(jsonEntries);
  });
});

describe('1.2.0 entry', () => {
  const entry = getVersionEntry('1.2.0')!;

  it('leads with a Security section that says there is a security fix', () => {
    expect(entry.sections[0]!.label).toBe('Security');
    expect(entry.sections[0]!.items.join(' ')).toMatch(/security fix/i);
    expect(entry.sections[0]!.items.join(' ')).toMatch(/password manager/i);
  });

  it('keeps bullets short enough to read on a phone', () => {
    for (const s of entry.sections)
      for (const i of s.items) expect(i.length).toBeLessThanOrEqual(90);
  });

  it('uses plain hyphens and no internal codes', () => {
    const all = JSON.stringify(entry);
    expect(all).not.toMatch(/[\u2013\u2014]/);
    expect(all).not.toMatch(/\b(M\d+|SP\d+|DS\d+)\b/);
  });

  it('is mirrored in the mobile CHANGELOG.md', () => {
    const md = readFileSync(join(__dirname, '..', '..', '..', 'CHANGELOG.md'), 'utf8');
    expect(md).toMatch(/^## 1\.2\.0 - /m);
    for (const s of entry.sections) {
      expect(md).toContain(`### ${s.label}`);
      for (const i of s.items) expect(md).toContain(`- ${i}`);
    }
  });
});
