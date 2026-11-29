import { ApiError } from '@/api/client';
import { errorStatus, readerErrorCopy, readableNoun } from '@/screens/reader/readerErrorCopy';

const base = { offline: false, device: 'this phone' } as const;

it('names the readable in the content type’s own word', () => {
  expect(readableNoun('manga')).toBe('volume');
  expect(readableNoun('comic')).toBe('issue');
  expect(readableNoun('novel')).toBe('book');
  expect(readableNoun('ebook')).toBe('book');
  expect(readableNoun('audio')).toBe('audiobook');
  expect(readableNoun(null)).toBe('file');
  expect(readerErrorCopy({ ...base, contentType: 'audio', status: 500 }).title).toBe(
    "Couldn't open this audiobook",
  );
});

it('maps statuses to sentences', () => {
  const body = (status: number | null) =>
    readerErrorCopy({ ...base, contentType: 'ebook', status }).body;
  expect(body(404)).toBe('This file is no longer in the library.');
  expect(body(415)).toBe("This format can't be opened in the app.");
  expect(body(0)).toMatch(/Couldn't reach the server/);
  expect(body(500)).toMatch(/missing, damaged/);
});

it('offline wins over the status', () => {
  const c = readerErrorCopy({
    contentType: 'comic',
    status: 0,
    offline: true,
    device: 'this iPad',
  });
  expect(c.body).toBe(
    "You're offline and this issue isn't downloaded to this iPad. Connect and try again.",
  );
});

it('reads the status from the client error', () => {
  expect(errorStatus(new ApiError(404, null, 'x'))).toBe(404);
  expect(errorStatus(new TypeError('Network request failed'))).toBe(0);
  expect(errorStatus(undefined)).toBeNull();
});

it('a chapter is called a chapter, whatever the content type (ML-6)', () => {
  expect(readerErrorCopy({ ...base, contentType: 'manga', status: 404, chapter: true }).title).toBe(
    "Couldn't open this chapter",
  );
  expect(
    readerErrorCopy({ ...base, contentType: 'comic', status: 0, offline: true, chapter: true }).body,
  ).toMatch(/this chapter isn't downloaded/);
});
