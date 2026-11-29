import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';
import { apiErrorMessage } from '@/api/error-message';
import { LibraryFileRerouteResponse } from '@/api/schemas';

// POST /api/library-files/{id}/reroute with { seriesId, volumeNumber | chapterNumber }
// → { oldPath, newPath, libraryFileId }. Admin only (403 for members, which
// never signs out). Errors carry { error, code }: 409 same-destination,
// 409 destination-exists, 400 unit-not-allowed, 404 source-missing (the
// tracked file is not on disk; a library scan fixes it), 404 file-not-found
// (the file row is gone), 404 series-not-found (the destination series is
// gone). Older servers send a plain 404 (no code) for the last two. Several
// files of one unit move one call at a time, in order, stopping at the first
// error.

export type RerouteTarget =
  { seriesId: number; volumeNumber: number } | { seriesId: number; chapterNumber: string };

export interface RerouteVars {
  /** The series the files are in now. */
  fromSeriesId: number;
  fileIds: readonly number[];
  target: RerouteTarget;
}

/** A failed move, with the files that had already moved before it. */
export class RerouteFailure extends Error {
  readonly error: unknown;
  readonly moved: LibraryFileRerouteResponse[];
  readonly failedFileId: number;
  constructor(error: unknown, moved: LibraryFileRerouteResponse[], failedFileId: number) {
    super(error instanceof Error ? error.message : String(error));
    this.name = 'RerouteFailure';
    this.error = error;
    this.moved = moved;
    this.failedFileId = failedFileId;
  }
}

function rootError(err: unknown): unknown {
  return err instanceof RerouteFailure ? err.error : err;
}

/** The HTTP status of a failed move (0 when there was no response). */
export function rerouteErrorStatus(err: unknown): number {
  const e = rootError(err);
  return e instanceof ApiError ? e.status : 0;
}

/** The server's refusal `code` of a failed move, when it sent one. */
export function rerouteErrorCode(err: unknown): string | null {
  const e = rootError(err);
  if (!(e instanceof ApiError)) return null;
  const code = (e.body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

/** Human sentence for a failed move, from the response status and `code`. */
export function rerouteErrorMessage(err: unknown): string {
  const e = rootError(err);
  if (e instanceof ApiError) {
    const code = (e.body as { code?: unknown } | null)?.code;
    if (code === 'destination-exists')
      return 'A file is already at that spot. Pick another number.';
    if (code === 'same-destination') return 'The file is already there.';
    if (code === 'unit-not-allowed') return 'Books and audiobooks have no chapters.';
    if (code === 'source-missing') return 'This file is missing on the server. Run a library scan.';
    if (code === 'file-not-found') return 'This file no longer exists.';
    if (code === 'series-not-found') return 'That series no longer exists. Pick another.';
    if (e.status === 403) return 'Only admins can move files.';
    // Older servers: one 404 for either.
    if (e.status === 404) return 'This file or series no longer exists.';
  }
  return apiErrorMessage(e, 'Couldn’t move the file. Try again.');
}

/**
 * The file (or, on an older server, the file or the series) is gone, so the
 * sheet has nothing left to move: close it and refetch. A gone destination
 * (`series-not-found`) or a file missing on disk (`source-missing`) keeps the
 * sheet open with its hint.
 */
export function rerouteSourceGone(err: unknown): boolean {
  if (rerouteErrorStatus(err) !== 404) return false;
  const code = rerouteErrorCode(err);
  return code === null || code === 'file-not-found';
}

/** Everything that shows the source or target unit refetches. */
export function invalidateReroute(qc: QueryClient, from: number, to: number): void {
  for (const id of new Set([from, to])) {
    void qc.invalidateQueries({ queryKey: ['series', id] });
    void qc.invalidateQueries({ queryKey: ['series-chapters', id] });
  }
  void qc.invalidateQueries({ queryKey: ['library'] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
  void qc.invalidateQueries({ queryKey: ['calendar'] });
}

export function useRerouteFile() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: RerouteVars): Promise<LibraryFileRerouteResponse[]> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const moved: LibraryFileRerouteResponse[] = [];
      for (const id of vars.fileIds) {
        try {
          const raw = await client.post(`/api/library-files/${id}/reroute`, vars.target);
          moved.push(LibraryFileRerouteResponse.parse(raw));
        } catch (err) {
          throw new RerouteFailure(err, moved, id);
        }
      }
      return moved;
    },
    // A partial move or a vanished file changes the screens too. A vanished
    // destination also leaves the picker's search: refetch it so the gone
    // series can't be picked again.
    onSettled: (_data, err, vars) => {
      invalidateReroute(qc, vars.fromSeriesId, vars.target.seriesId);
      if (err && rerouteErrorCode(err) === 'series-not-found') {
        void qc.invalidateQueries({ queryKey: ['library-search'] });
      }
    },
  });
}
