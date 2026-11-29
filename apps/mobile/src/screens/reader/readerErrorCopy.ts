// What the reader's error screen says. The heading names the thing the user
// tried to open in the content type's own word, and the body maps the
// manifest failure to a sentence (never the raw request string).

import type { ContentType } from '@/api/schemas';
import { ApiError } from '@/api/client';

/** The word for one readable of a content type, lower case ("file" when unknown). */
export function readableNoun(ct: ContentType | null): string {
  switch (ct) {
    case null:
      return 'file';
    case 'comic':
      return 'issue';
    case 'novel':
    case 'ebook':
      return 'book';
    case 'audio':
      return 'audiobook';
    default:
      return 'volume';
  }
}

/** The HTTP status of a manifest failure: 0 for no response, null when unknown. */
export function errorStatus(err: unknown): number | null {
  if (err instanceof ApiError) return err.status;
  if (err instanceof TypeError) return 0; // fetch: no response came back
  return null;
}

export interface ReaderErrorCopy {
  title: string;
  body: string;
}

export function readerErrorCopy(args: {
  contentType: ContentType | null;
  status: number | null;
  offline: boolean;
  /** Opened as a chapter file (manga / comics grabbed chapter by chapter). */
  chapter?: boolean | undefined;
  /** "this phone" / "this iPad" for the offline sentence. */
  device: string;
}): ReaderErrorCopy {
  const noun = args.chapter ? 'chapter' : readableNoun(args.contentType);
  const title = `Couldn't open this ${noun}`;
  if (args.offline) {
    return {
      title,
      body: `You're offline and this ${noun} isn't downloaded to ${args.device}. Connect and try again.`,
    };
  }
  switch (args.status) {
    case 404:
      return { title, body: 'This file is no longer in the library.' };
    case 415:
      return { title, body: "This format can't be opened in the app." };
    case 0:
      return { title, body: "Couldn't reach the server. Check your connection and try again." };
    case 403:
      return { title, body: "Your account doesn't have access to this file." };
    default:
      return {
        title,
        body: "The file may be missing, damaged, or in a format the reader doesn't support.",
      };
  }
}
