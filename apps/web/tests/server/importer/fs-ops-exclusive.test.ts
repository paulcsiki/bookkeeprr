import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as realFs from 'node:fs';
import type * as FsModule from 'node:fs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Force the cross-filesystem path (EXDEV), where the copy used to overwrite.
const state = vi.hoisted(() => ({ onLink: null as null | ((src: string, dst: string) => void) }));
vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof FsModule>('node:fs');
  return {
    ...actual,
    linkSync: (src: string, dst: string) => {
      state.onLink?.(src, dst);
      const err = new Error('EXDEV') as NodeJS.ErrnoException;
      err.code = 'EXDEV';
      throw err;
    },
  };
});

import { hardlinkOrCopy } from '@/server/importer/fs-ops';
import { placeFileAt } from '@/server/importer/place';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bk-fsops-'));
  state.onLink = null;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('exclusive placement across filesystems', () => {
  it('a copy never overwrites an existing destination', async () => {
    const src = join(dir, 'src.cbz');
    const dst = join(dir, 'dst.cbz');
    writeFileSync(src, 'new');
    writeFileSync(dst, 'winner');
    await expect(hardlinkOrCopy(src, dst)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(readFileSync(dst, 'utf8')).toBe('winner');
  });

  it('placeFileAt takes the next free name when another writer claims the first', async () => {
    const src = join(dir, 'src.cbz');
    writeFileSync(src, 'mine');
    const target = join(dir, 'lib');
    // A competing writer lands on the chosen name between resolve and copy.
    state.onLink = (_s, dst) => {
      if (dst.endsWith('Vol 03.cbz') && !realFs.existsSync(dst)) writeFileSync(dst, 'theirs');
    };
    const placed = await placeFileAt({
      targetDir: target,
      filename: 'Vol 03.cbz',
      sourcePath: src,
      sizeBytes: 4,
      allowIdentical: false,
    });
    expect(placed.path).toBe(join(target, 'Vol 03 (1).cbz'));
    expect(readFileSync(join(target, 'Vol 03.cbz'), 'utf8')).toBe('theirs');
    expect(readFileSync(placed.path, 'utf8')).toBe('mine');
  });
});
