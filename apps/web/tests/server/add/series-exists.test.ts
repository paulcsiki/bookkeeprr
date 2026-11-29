import { describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import {
  SeriesExistsError,
  throwIfSeriesExists,
  toastAddError,
} from '@/components/add/series-exists';

function res(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('throwIfSeriesExists', () => {
  it('passes non-409 responses through', async () => {
    await expect(throwIfSeriesExists(res(201, { id: 1 }))).resolves.toBeUndefined();
  });

  it('throws with the existing series id from the 409 body', async () => {
    const err = await throwIfSeriesExists(
      res(409, { error: 'series already exists', id: 7 }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SeriesExistsError);
    expect((err as SeriesExistsError).seriesId).toBe(7);
  });

  it('throws with a null id for an older 409 body', async () => {
    const err = await throwIfSeriesExists(res(409, { error: 'series already exists' })).catch(
      (e: unknown) => e,
    );
    expect((err as SeriesExistsError).seriesId).toBeNull();
  });
});

describe('toastAddError', () => {
  it('offers View series for a known existing series', () => {
    const view = vi.fn();
    toastAddError(new SeriesExistsError(7), 'Berserk', view);
    const [msg, opts] = vi.mocked(toast.info).mock.calls.at(-1)!;
    expect(msg).toBe('Berserk is already in your library');
    const action = (opts as { action: { label: string; onClick: () => void } }).action;
    expect(action.label).toBe('View series');
    action.onClick();
    expect(view).toHaveBeenCalledWith(7);
  });

  it('shows other failures as errors', () => {
    toastAddError(new Error('HTTP 500'), 'Berserk', vi.fn());
    expect(toast.error).toHaveBeenCalledWith('HTTP 500');
  });
});
