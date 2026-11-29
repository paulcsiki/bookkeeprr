import { describe, expect, it } from 'vitest';
import { readerDocumentTitle } from '@/components/reader/ReaderShell';

describe('readerDocumentTitle', () => {
  it('names the tab after the title and volume', () => {
    expect(readerDocumentTitle('Solo Leveling', 'Volume 1')).toBe(
      'Solo Leveling · Volume 1 · bookkeeprr',
    );
  });

  it('drops a missing volume label', () => {
    expect(readerDocumentTitle('Clariel', null)).toBe('Clariel · bookkeeprr');
    expect(readerDocumentTitle('Clariel', '')).toBe('Clariel · bookkeeprr');
  });
});
