import type * as http from 'node:http';

export declare const PEER_HEADER: 'x-bookkeeprr-peer';
export declare const PEER_STAMP_ENV: 'BOOKKEEPRR_PEER_STAMPED';
export declare function stampPeer(req: http.IncomingMessage): void;
export declare function installPeerStamp(httpModule?: typeof http): () => void;
