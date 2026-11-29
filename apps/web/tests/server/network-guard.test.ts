import { describe, expect, it } from 'vitest';
import { takeBlockedRequests } from '../helpers/network-guard';

describe('test network guard', () => {
  it('fails outbound requests at once, like an offline machine, and records them', async () => {
    const started = Date.now();
    await expect(fetch('https://openlibrary.org/search.json?q=x')).rejects.toThrow(TypeError);
    expect(Date.now() - started).toBeLessThan(1000);
    // Taken here so this deliberate leak does not fail the test.
    expect(takeBlockedRequests()).toEqual(['https://openlibrary.org/search.json?q=x']);
  });
});
