import { misplacedFilesOf } from '@/api/schemas';
import { promptRenameFiles } from '@/features/library/renamePrompt';
import { useRenamePrompt } from '@/state/renamePromptStore';
import { useToasts } from '@/state/toastStore';

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  useRenamePrompt.setState({ seriesId: null, all: false });
});

describe('misplacedFilesOf', () => {
  it('reads the count, and 0 for anything else', () => {
    expect(misplacedFilesOf({ misplacedFiles: 4 })).toBe(4);
    expect(misplacedFilesOf({ ok: true })).toBe(0);
    expect(misplacedFilesOf({ misplacedFiles: 'x' })).toBe(0);
    expect(misplacedFilesOf(undefined)).toBe(0);
    expect(misplacedFilesOf(null)).toBe(0);
  });
});

describe('promptRenameFiles', () => {
  it('does nothing for zero or undefined', () => {
    promptRenameFiles(0, { kind: 'all' });
    promptRenameFiles(undefined, { kind: 'all' });
    expect(useToasts.getState().toasts).toHaveLength(0);
  });

  it('toasts with the web copy and a Rename files action (singular and plural)', () => {
    promptRenameFiles(1, { kind: 'all' });
    expect(useToasts.getState().toasts[0]?.message).toBe(
      '1 file is now in the wrong folder or named the old way',
    );
    promptRenameFiles(2, { kind: 'all' });
    expect(useToasts.getState().toasts[1]?.message).toBe(
      '2 files are now in the wrong folder or named the old way',
    );
    expect(useToasts.getState().toasts[1]?.action?.label).toBe('Rename files');
  });

  it('the action asks for one series or for Rename all', () => {
    promptRenameFiles(2, { kind: 'series', seriesId: 8 });
    useToasts.getState().toasts[0]!.action!.onPress();
    expect(useRenamePrompt.getState()).toEqual({ seriesId: 8, all: false });
    promptRenameFiles(2, { kind: 'all' });
    useToasts.getState().toasts[1]!.action!.onPress();
    expect(useRenamePrompt.getState()).toEqual({ seriesId: null, all: true });
  });
});
