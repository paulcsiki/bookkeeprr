import type { DownloadClientKind } from '@/server/db/downloads';
import type { DownloadRow } from '@/server/db/schema';

export type ClientStatus = {
  ref: string;
  status: 'queued' | 'downloading' | 'completed' | 'failed' | 'missing';
  bytesDownloaded?: number;
  progress?: number;
  speed?: number;
  error?: string;
  rawState?: string;
  /**
   * The user paused the item in the client. A paused item makes no progress
   * by design, so the watcher must not treat it as stalled.
   */
  paused?: boolean;
  /**
   * The client holds the item without transferring by design (queued behind
   * its active limit, rechecking, moving). Like `paused`, never a stall.
   */
  waiting?: boolean;
};

export type PayloadFile = { name: string; size: number };

export type Payload =
  | { kind: 'ready'; rootDir: string; files: PayloadFile[]; cleanup?: () => Promise<void> }
  | { kind: 'gone'; reason: string }
  /** The client knows the torrent but its files aren't (yet) visible locally. */
  | { kind: 'not-ready'; reason: string };

export interface DownloadClient {
  kind: DownloadClientKind;
  isConfigured(): Promise<boolean>;
  poll(downloads: DownloadRow[]): Promise<ClientStatus[]>;
  remove(ref: string, opts?: { deleteFiles?: boolean }): Promise<void>;
  fetchPayload(download: DownloadRow): Promise<Payload>;
}
