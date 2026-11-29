import { toast } from 'sonner';

/**
 * POST /api/series answered 409: the series is already in the library.
 * `seriesId` is the existing series when the server could identify it.
 */
export class SeriesExistsError extends Error {
  constructor(readonly seriesId: number | null) {
    super('series already exists');
    this.name = 'SeriesExistsError';
  }
}

/** Throws {@link SeriesExistsError} when `res` is the add route's 409. */
export async function throwIfSeriesExists(res: Response): Promise<void> {
  if (res.status !== 409) return;
  const body = (await res
    .clone()
    .json()
    .catch(() => ({}))) as { id?: unknown };
  throw new SeriesExistsError(typeof body.id === 'number' ? body.id : null);
}

/**
 * Toasts an add failure. An already-in-library conflict is informational and
 * offers "View series" when the existing series is known; anything else is an
 * error toast with the message.
 */
export function toastAddError(err: Error, title: string, viewSeries: (id: number) => void): void {
  if (err instanceof SeriesExistsError) {
    const id = err.seriesId;
    toast.info(
      `${title} is already in your library`,
      id != null ? { action: { label: 'View series', onClick: () => viewSeries(id) } } : undefined,
    );
    return;
  }
  toast.error(err.message);
}
