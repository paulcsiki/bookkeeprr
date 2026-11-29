import { installFetchMock } from '@/lib/e2e-fetch-mock';

const originalFetch = globalThis.fetch;

beforeAll(() => {
  installFetchMock();
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe('e2e-fetch-mock downloads', () => {
  it('serves the Activity tab badge counts', async () => {
    const res = await fetch('https://srv/api/downloads/counts');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ active: 1, failed: 1, failedRecent: 1 });
  });
});
