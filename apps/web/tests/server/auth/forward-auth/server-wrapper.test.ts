import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { installPeerStamp, PEER_HEADER, PEER_STAMP_ENV } from '../../../../server-wrapper.mjs';
import {
  PEER_HEADER as APP_PEER_HEADER,
  PEER_STAMP_ENV as APP_STAMP_ENV,
} from '@/server/auth/forward-auth/peer';

let undo: (() => void) | null = null;
let server: http.Server | null = null;

afterEach(async () => {
  undo?.();
  undo = null;
  if (server !== null) await new Promise<void>((r) => server!.close(() => r()));
  server = null;
});

async function startEchoServer(): Promise<number> {
  undo = installPeerStamp(http);
  server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        peer: req.headers[PEER_HEADER] ?? null,
        rawCount: req.rawHeaders.filter((h, i) => i % 2 === 0 && h.toLowerCase() === PEER_HEADER)
          .length,
      }),
    );
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  return (server.address() as AddressInfo).port;
}

function get(port: number, headers: Record<string, string>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/', headers }, (res) => {
      let body = '';
      res.on('data', (c: Buffer) => (body += c.toString()));
      res.on('end', () => resolve(JSON.parse(body) as Record<string, unknown>));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('server-wrapper peer stamp', () => {
  it('sets the peer header to the socket address', async () => {
    const port = await startEchoServer();
    const body = await get(port, {});
    expect(body.peer).toBe('127.0.0.1');
    expect(body.rawCount).toBe(1);
  });

  it('overwrites a client-supplied peer header', async () => {
    const port = await startEchoServer();
    const body = await get(port, {
      'X-Bookkeeprr-Peer': '10.0.0.1',
      'x-forwarded-for': '10.0.0.1',
    });
    expect(body.peer).toBe('127.0.0.1');
    expect(body.rawCount).toBe(1);
  });

  it('uses the same header and flag names as the app', () => {
    expect(PEER_HEADER).toBe(APP_PEER_HEADER);
    expect(PEER_STAMP_ENV).toBe(APP_STAMP_ENV);
  });

  it('undo restores the original createServer', () => {
    const original = http.createServer;
    const restore = installPeerStamp(http);
    expect(http.createServer).not.toBe(original);
    restore();
    expect(http.createServer).toBe(original);
  });
});
