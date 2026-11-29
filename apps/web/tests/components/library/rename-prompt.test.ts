import { describe, expect, it, vi, beforeEach } from 'vitest';

const info = vi.fn();
vi.mock('sonner', () => ({ toast: { info: (...a: unknown[]) => info(...a) } }));

import {
  promptRenameFiles,
  RENAME_ALL_HREF,
  seriesRenameHref,
} from '@/components/library/rename-prompt';

beforeEach(() => info.mockReset());

describe('promptRenameFiles', () => {
  it('stays quiet when nothing is misplaced or the server did not say', () => {
    promptRenameFiles(0, RENAME_ALL_HREF, vi.fn());
    promptRenameFiles(undefined, RENAME_ALL_HREF, vi.fn());
    expect(info).not.toHaveBeenCalled();
  });

  it('offers a Rename files action that leads to the rename preview', () => {
    const navigate = vi.fn();
    promptRenameFiles(3, seriesRenameHref(7), navigate);
    expect(info).toHaveBeenCalledTimes(1);
    const [title, opts] = info.mock.calls[0] as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(title).toMatch(/^3 files are/);
    expect(opts.action.label).toBe('Rename files');
    opts.action.onClick();
    expect(navigate).toHaveBeenCalledWith('/library/7?action=rename');
  });
});
