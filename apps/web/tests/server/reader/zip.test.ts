import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { listEntries, readEntry } from '@/server/reader/formats/zip';

const CBZ = resolve(__dirname, '../../fixtures/reader/sample.cbz');

describe('zip reader', () => {
  it('lists all entries', async () => {
    const names = await listEntries(CBZ);
    expect(names.sort()).toEqual(['001.png', '002.png', '003.png', 'cover.txt']);
  });

  it('reads a stored/deflated entry to bytes (png magic)', async () => {
    const buf = await readEntry(CBZ, '001.png');
    expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it('throws on unknown entry', async () => {
    await expect(readEntry(CBZ, 'nope.png')).rejects.toThrow();
  });
});

describe('zip reader limits', () => {
  // A deflate entry whose central directory claims a tiny size but inflates
  // to far more must be refused without inflating it all.
  it('refuses an entry that inflates past its declared size', async () => {
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { deflateRawSync } = await import('node:zlib');
    const dir = await mkdtemp(join(tmpdir(), 'zip-bomb-'));
    try {
      const payload = Buffer.alloc(64 * 1024 * 1024, 0);
      const comp = deflateRawSync(payload);
      const name = Buffer.from('a.xhtml');
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(8, 8);
      local.writeUInt32LE(comp.length, 18);
      local.writeUInt32LE(10, 22); // lies: declares 10 bytes
      local.writeUInt16LE(name.length, 26);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(8, 10);
      central.writeUInt32LE(comp.length, 20);
      central.writeUInt32LE(10, 24);
      central.writeUInt16LE(name.length, 28);
      const cdOffset = 30 + name.length + comp.length;
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(1, 8);
      eocd.writeUInt16LE(1, 10);
      eocd.writeUInt32LE(46 + name.length, 12);
      eocd.writeUInt32LE(cdOffset, 16);
      const file = join(dir, 'bomb.zip');
      await writeFile(file, Buffer.concat([local, name, comp, central, name, eocd]));
      await expect(readEntry(file, 'a.xhtml')).rejects.toThrow(/size/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a central directory claiming more compressed bytes than the file holds', async () => {
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'zip-big-'));
    try {
      const name = Buffer.from('b.bin');
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(name.length, 26);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt32LE(0x7fffffff, 20); // claims ~2 GB
      central.writeUInt32LE(0x7fffffff, 24);
      central.writeUInt16LE(name.length, 28);
      const cdOffset = 30 + name.length;
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(1, 8);
      eocd.writeUInt16LE(1, 10);
      eocd.writeUInt32LE(46 + name.length, 12);
      eocd.writeUInt32LE(cdOffset, 16);
      const file = join(dir, 'big.zip');
      await writeFile(file, Buffer.concat([local, name, central, name, eocd]));
      await expect(readEntry(file, 'b.bin')).rejects.toThrow(/zip:/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
