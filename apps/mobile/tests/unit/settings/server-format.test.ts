import { readFileSync } from 'fs';
import { join } from 'path';
import {
  agoLabel,
  dayLabel,
  generatePassword,
  releaseNoteBlocks,
  sizeLabel,
  uptimeLabel,
} from '@/features/settings/server/format';

const NOW = Date.parse('2026-11-23T12:00:00Z');

describe('agoLabel', () => {
  it('says Never for no value or a bad date', () => {
    expect(agoLabel(null, NOW)).toBe('Never');
    expect(agoLabel(undefined, NOW)).toBe('Never');
    expect(agoLabel('not a date', NOW)).toBe('Never');
  });
  it('counts minutes, hours and days', () => {
    expect(agoLabel('2026-11-23T11:59:50Z', NOW)).toBe('now');
    expect(agoLabel('2026-11-23T11:55:00Z', NOW)).toBe('5m ago');
    expect(agoLabel('2026-11-23T10:00:00Z', NOW)).toBe('2h ago');
    expect(agoLabel('2026-11-22T11:00:00Z', NOW)).toBe('yesterday');
    expect(agoLabel('2026-10-13T12:00:00Z', NOW)).toBe('41d ago');
  });
  it('takes epoch milliseconds too', () => {
    expect(agoLabel(NOW - 3 * 3_600_000, NOW)).toBe('3h ago');
  });
});

describe('uptimeLabel', () => {
  it('uses the two largest units', () => {
    expect(uptimeLabel(100)).toBe('1m');
    expect(uptimeLabel(4 * 3600 + 12 * 60)).toBe('4h 12m');
    expect(uptimeLabel(9 * 86400 + 4 * 3600)).toBe('9d 4h');
  });
});

describe('releaseNoteBlocks', () => {
  it('splits headings, bullets and paragraphs and drops markdown markers', () => {
    expect(
      releaseNoteBlocks(
        '## Features\n- **AI agents** over MCP\n* [Docs](https://x.y) added\n\nPlain `text`.',
      ),
    ).toEqual([
      { kind: 'heading', text: 'Features' },
      { kind: 'bullet', text: 'AI agents over MCP' },
      { kind: 'bullet', text: 'Docs added' },
      { kind: 'text', text: 'Plain text.' },
    ]);
  });
  it('returns nothing for an empty body', () => {
    expect(releaseNoteBlocks('  \n')).toEqual([]);
  });
  it('keeps underscores inside names like env vars', () => {
    expect(
      releaseNoteBlocks(
        '- Set `BOOKKEEPRR_TRUSTED_PROXIES` and __this__ and _that_ and snake_case_name',
      ),
    ).toEqual([
      {
        kind: 'bullet',
        text: 'Set BOOKKEEPRR_TRUSTED_PROXIES and this and that and snake_case_name',
      },
    ]);
  });
});

describe('releaseNoteBlocks with the 1.2.0 release notes', () => {
  const md = readFileSync(join(__dirname, '../../../../../CHANGELOG.md'), 'utf8');
  const start = md.indexOf('## v1.2.0 ');
  const body = md.slice(start).split(/\n## /)[0]!.split('\n').slice(1).join('\n');
  const blocks = releaseNoteBlocks(body);

  it('has the four groups, in order, as headings', () => {
    expect(blocks.filter((b) => b.kind === 'heading').map((b) => b.text)).toEqual([
      'Security',
      'Added',
      'Changed',
      'Fixed',
    ]);
  });
  it('states the security fix first without describing it', () => {
    expect(blocks[0]).toEqual({ kind: 'heading', text: 'Security' });
    expect(blocks[1]!.text).toMatch(/^This release includes a security fix\. Please update\./);
    expect(blocks.some((b) => /forward-auth|TRUSTED_PROXIES|rate limit/i.test(b.text))).toBe(false);
  });
  it('leaves no markdown markers or link syntax in any block', () => {
    for (const b of blocks) expect(b.text).not.toMatch(/\*\*|`|\]\(|^#/);
  });
  it('has no overlong bullets (they wrap to a few lines on a phone)', () => {
    for (const b of blocks.filter((x) => x.kind === 'bullet')) {
      expect(b.text.length).toBeLessThanOrEqual(210);
    }
  });
});

describe('generatePassword', () => {
  it('makes a 14 character password without look-alike characters, each time different', () => {
    const a = generatePassword();
    expect(a).toMatch(/^[a-hj-km-np-zA-HJ-KM-NP-Z2-9]{14}$/);
    expect(generatePassword()).not.toBe(a);
  });
});

describe('sizeLabel and dayLabel', () => {
  it('formats bytes', () => {
    expect(sizeLabel(512)).toBe('512 B');
    expect(sizeLabel(4096)).toBe('4.0 KiB');
    expect(sizeLabel(1.2 * 1024 * 1024)).toBe('1.2 MiB');
  });
  it('names today, yesterday and the weekday', () => {
    const now = new Date(2026, 10, 23, 15, 0).getTime();
    expect(dayLabel(new Date(2026, 10, 23, 1, 0).getTime(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 22, 23, 0).getTime(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 20, 12, 0).getTime(), now)).toBe('Fri');
    expect(dayLabel(new Date(2026, 9, 1, 12, 0).getTime(), now)).toBe('Oct 1');
  });
});
