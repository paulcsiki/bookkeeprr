// Production entry point: wraps Next's standalone server.js so every request
// carries the real TCP peer address in an internal header that clients cannot
// forge.
//
// Next route handlers and the proxy never see the socket. Next only fills in
// X-Forwarded-For when the client did not send one, so anything read from it
// can be client-controlled. This wrapper deletes every client-supplied copy of
// PEER_HEADER and sets it to `socket.remoteAddress` before Next handles the
// request. Forward-auth trust and client-IP resolution
// (src/server/auth/forward-auth/peer.ts) are based on that header.
//
// Usage: `node server-wrapper.mjs [path/to/server.js]` (default: the server.js
// next to this file, which is where the Docker image puts both).

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Internal header carrying the TCP peer address. Keep in sync with peer.ts. */
export const PEER_HEADER = 'x-bookkeeprr-peer';

/**
 * Set in this process by installPeerStamp. The app only believes PEER_HEADER
 * when it is set, so a server started without the wrapper (`next start`,
 * `node server.js`) ignores a forged header instead of trusting it.
 */
export const PEER_STAMP_ENV = 'BOOKKEEPRR_PEER_STAMPED';

/**
 * Replace any client-supplied PEER_HEADER on an incoming request with the
 * socket's remote address (raw and parsed header views both).
 *
 * @param {import('node:http').IncomingMessage} req
 */
export function stampPeer(req) {
  const addr = req.socket?.remoteAddress ?? '';
  const raw = Array.isArray(req.rawHeaders) ? req.rawHeaders : [];
  const kept = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    if (String(raw[i]).toLowerCase() !== PEER_HEADER) kept.push(raw[i], raw[i + 1]);
  }
  kept.push(PEER_HEADER, addr);
  req.rawHeaders = kept;
  const headers = req.headers;
  delete headers[PEER_HEADER];
  headers[PEER_HEADER] = addr;
}

/**
 * Make every HTTP server created from now on stamp the peer header on
 * 'request' and 'upgrade' events before any listener runs.
 *
 * @param {typeof import('node:http')} [httpModule]
 * @returns {() => void} undo
 */
export function installPeerStamp(httpModule = http) {
  process.env[PEER_STAMP_ENV] = '1';
  const original = httpModule.createServer;
  httpModule.createServer = function createServerWithPeerStamp(...args) {
    const server = original.apply(this, args);
    const emit = server.emit;
    server.emit = function emitWithPeerStamp(event, req, ...rest) {
      if ((event === 'request' || event === 'upgrade') && req) stampPeer(req);
      return emit.call(this, event, req, ...rest);
    };
    return server;
  };
  return () => {
    httpModule.createServer = original;
  };
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === self) {
  installPeerStamp();
  const target = path.resolve(process.argv[2] ?? path.join(path.dirname(self), 'server.js'));
  await import(pathToFileURL(target).href);
}
