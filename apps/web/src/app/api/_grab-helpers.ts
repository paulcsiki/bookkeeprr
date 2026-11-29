import { NextResponse } from 'next/server';
import type { GrabError } from '@/server/grabber';

/**
 * Map a grabber error to an HTTP response. Shared by the per-release grab route
 * and the interactive force-grab route so the status mapping stays in one place.
 * The `satisfies never` default makes a new GrabError variant a compile error
 * here rather than a silently-unmapped 500.
 */
export function mapGrabErrorToHttp(error: GrabError): Response {
  switch (error.code) {
    case 'not-found':
    case 'orphaned':
      return NextResponse.json({ error: error.message }, { status: 404 });
    case 'already-grabbed':
    case 'duplicate-grab':
      // `downloadId` is the download row that blocks the grab, so a client can
      // offer "View download" instead of a dead end.
      return NextResponse.json(
        { error: error.message, code: error.code, downloadId: error.downloadId },
        { status: 409 },
      );
    case 'suwayomi-not-linked':
      // A conflict: the release (or its torrent) is already tracked by a
      // download, or a Suwayomi release is not from the series' current
      // confirmed link. `code` lets clients branch without parsing the message.
      return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    case 'not-configured':
      return NextResponse.json(
        {
          error: error.message,
          hint:
            error.client === 'suwayomi'
              ? 'configure /settings/suwayomi'
              : 'configure /settings/download-clients',
        },
        { status: 503 },
      );
    case 'malformed-link':
      return NextResponse.json({ error: error.message }, { status: 400 });
    case 'qbt-add-failed':
    case 'suwayomi-add-failed':
    case 'qbt-not-visible':
    case 'download-link-failed':
      return NextResponse.json({ error: error.message }, { status: 502 });
    default:
      error satisfies never;
      return NextResponse.json({ error: 'unknown grab error' }, { status: 500 });
  }
}
