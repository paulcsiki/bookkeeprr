/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { FolderCard } from '@/components/library/groups/FolderCard';
import type { GroupNode } from '@/components/library/groups/lib';

const group: GroupNode = {
  id: 1,
  name: 'Books',
  parentId: null,
  path: 'Books',
  seriesCount: 1,
  subgroupCount: 0,
};

const covers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    coverUrl: `https://is1-ssl.mzstatic.com/image/${i}.jpg`,
    seed: i + 1,
  }));

describe('FolderCard fan', () => {
  it('renders one fan cover with an image for a single (audiobook) member', () => {
    const { container } = render(
      <FolderCard group={group} fanCovers={covers(1)} onOpen={() => {}} dropState="idle" />,
    );
    expect(container.querySelectorAll('.fan')).toHaveLength(1);
    expect(container.querySelectorAll('.fan img')).toHaveLength(1);
  });

  it('renders at most three fan covers', () => {
    const { container } = render(
      <FolderCard group={group} fanCovers={covers(5)} onOpen={() => {}} dropState="idle" />,
    );
    expect(container.querySelectorAll('.fan')).toHaveLength(3);
  });

  it('renders no fan covers when the group has none', () => {
    const { container } = render(
      <FolderCard group={group} fanCovers={[]} onOpen={() => {}} dropState="idle" />,
    );
    expect(container.querySelectorAll('.fan')).toHaveLength(0);
  });

  it('keeps the fan row at a definite width (fans are percent-sized and collapse to 0 in a shrink-to-fit row)', () => {
    const css = readFileSync(join(__dirname, '../../src/app/globals.css'), 'utf8');
    const rule = /\.lib-folder \.fan-row\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/width:\s*100%/);
  });
});
