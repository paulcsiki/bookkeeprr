import { afterEach, describe, it, expect } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  __archiveListMissesForTest,
  listImageEntries,
  readArchiveEntry,
  sevenZipBin,
} from '@/server/reader/formats/archive';

const CBZ = resolve(__dirname, '../../fixtures/reader/sample.cbz');

function sevenZipAvailable(): boolean {
  try {
    execFileSync(sevenZipBin(), ['i'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'bk-archive-'));
  dirs.push(d);
  return d;
};
const savedBin = process.env.BOOKKEEPRR_7Z_BIN;
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  if (savedBin === undefined) delete process.env.BOOKKEEPRR_7Z_BIN;
  else process.env.BOOKKEEPRR_7Z_BIN = savedBin;
});

describe('archive adapter', () => {
  it('lists image entries in natural order, excluding non-images', async () => {
    expect(await listImageEntries(CBZ)).toEqual(['001.png', '002.png', '003.png']);
  });

  it('reads an entry with png content-type', async () => {
    const { buffer, contentType } = await readArchiveEntry(CBZ, '001.png');
    expect(buffer.length).toBeGreaterThan(0);
    expect(contentType).toBe('image/png');
  });

  it('caches the listing per file and re-lists when the file changes', async () => {
    const p = join(tmp(), 'vol.cbz');
    copyFileSync(CBZ, p);
    const before = __archiveListMissesForTest();
    await listImageEntries(p);
    await listImageEntries(p);
    await listImageEntries(p);
    expect(__archiveListMissesForTest() - before).toBe(1);

    // A replaced file (new mtime) is listed again.
    const later = new Date(Date.now() + 60_000);
    utimesSync(p, later, later);
    await listImageEntries(p);
    expect(__archiveListMissesForTest() - before).toBe(2);
  });

  it('says when the 7z binary is missing', async () => {
    const p = join(tmp(), 'vol.cbr');
    writeFileSync(p, 'Rar!\x1a\x07\x00 not really');
    process.env.BOOKKEEPRR_7Z_BIN = '/nonexistent/7z-binary';
    await expect(listImageEntries(p)).rejects.toThrow(/7z is not available/);
  });

  it.skipIf(!sevenZipAvailable())('says when an archive is unreadable', async () => {
    const p = join(tmp(), 'broken.cbr');
    writeFileSync(p, 'Rar!\x1a\x07\x00 not really');
    await expect(listImageEntries(p)).rejects.toThrow(/could not read the archive/);
  });
});
