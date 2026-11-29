import { ApiError } from '@/api/client';
import { searchErrorBody } from '@/features/search/DiscoverScope';

// Cosmetic (discover round 3): a 400 or 403 is not "couldn't reach the server".
it.each([
  [new TypeError('Network request failed'), /couldn't reach the server/],
  [new ApiError(0, null, 'timed out'), /couldn't reach the server/],
  [new ApiError(403, null, 'x'), /permission/],
  [new ApiError(400, null, 'x'), /couldn't run this search/],
  [new ApiError(502, null, 'x'), /couldn't run this search/],
])('%s', (err, copy) => {
  expect(searchErrorBody(err)).toMatch(copy);
});
