'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { FolderOpen, HardDrive, Image as ImageIcon } from 'lucide-react';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';
import { CONTENT_TYPE_VAR } from '@bookkeeprr/ui';
import type { ContentTypePaths, TorrentCleanup, ImageCache } from '@/server/db/settings/library';
import {
  Cards,
  Row,
  SaveBar,
  SegEnd,
  SettingsCard,
  TextIn,
  ToggleEnd,
  inputCls,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';

export type StorageFallbacks = Record<ContentType, { libraryRoot: string; qbtCategory: string }>;

const TYPE_TAB: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  light_novel: 'Light novels',
  ebook: 'eBooks',
  audiobook: 'Audiobooks',
};

const CLEANUP_MODES: { v: TorrentCleanup['mode']; l: string }[] = [
  { v: 'never', l: 'Never' },
  { v: 'after_import', l: 'After import' },
  { v: 'after_ratio', l: 'Seed ratio' },
  { v: 'after_seed_time', l: 'Seed time' },
];

type Draft = { paths: ContentTypePaths; cleanup: TorrentCleanup; imageCache: ImageCache };

export function StorageForm({
  initialPaths,
  initialCleanup,
  initialImageCache,
  imageCacheDirDefault,
  fallbacks,
}: {
  initialPaths: ContentTypePaths;
  initialCleanup: TorrentCleanup;
  initialImageCache: ImageCache;
  imageCacheDirDefault: string;
  fallbacks: StorageFallbacks;
}): React.JSX.Element {
  const d = useDraft<Draft>({
    paths: initialPaths,
    cleanup: initialCleanup,
    imageCache: initialImageCache,
  });
  const [saving, setSaving] = useState(false);
  const { paths, cleanup, imageCache } = d.v;

  function setPathField(
    type: ContentType,
    field: 'libraryRoot' | 'qbtCategory',
    value: string,
  ): void {
    d.set((prev) => ({
      ...prev,
      paths: { ...prev.paths, [type]: { ...prev.paths[type], [field]: value } },
    }));
  }
  function setCleanup(p: Partial<TorrentCleanup>): void {
    d.set((prev) => ({ ...prev, cleanup: { ...prev.cleanup, ...p } }));
  }
  function setImageCache(p: Partial<ImageCache>): void {
    d.set((prev) => ({ ...prev, imageCache: { ...prev.imageCache, ...p } }));
  }

  // Light client-side validation before letting the server be the source of truth.
  const ratioInvalid = cleanup.mode === 'after_ratio' && !(Number(cleanup.ratio) > 0);
  const seedMinutesInvalid =
    cleanup.mode === 'after_seed_time' && !(Number(cleanup.seedMinutes) > 0);
  const error = ratioInvalid
    ? 'Enter a seed ratio greater than 0 before saving'
    : seedMinutesInvalid
      ? 'Enter a positive seed time before saving'
      : null;

  async function save(): Promise<void> {
    // Normalize the cleanup payload to match the zod schema (drop irrelevant
    // optional fields for the active mode so .strict() never rejects).
    const cleanupBody: TorrentCleanup = {
      mode: cleanup.mode,
      deleteFiles: cleanup.deleteFiles,
      ...(cleanup.mode === 'after_ratio' ? { ratio: Number(cleanup.ratio) } : {}),
      ...(cleanup.mode === 'after_seed_time' ? { seedMinutes: Number(cleanup.seedMinutes) } : {}),
    };
    setSaving(true);
    try {
      const r = await apiFetch('/api/settings/storage', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentTypePaths: paths,
          torrentCleanup: cleanupBody,
          imageCache,
        }),
      });
      if (!r.ok) {
        const text = await r.text();
        toast.error(`Save failed (${r.status}): ${text}`);
        return;
      }
      d.commit({ paths, cleanup: cleanupBody, imageCache });
      toast.success('Storage settings saved');
    } catch (err) {
      toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Cards>
        <SettingsCard
          title="Library folders"
          desc="Each content type can have its own absolute library root and torrent client category (rTorrent: label). Leave a field blank to use the default shown as its placeholder; folders inside follow your Naming templates."
          icon={HardDrive}
        >
          <div className="hidden grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] gap-4 bg-elevated px-5 py-2.5 lg:grid">
            {['Type', 'Library folder', 'Torrent category'].map((h) => (
              <span
                key={h}
                className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground"
              >
                {h}
              </span>
            ))}
          </div>
          {CONTENT_TYPES.map((type) => (
            <div
              key={type}
              className="grid items-center gap-3 px-5 py-3.5 lg:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] lg:gap-4"
            >
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <span
                  className="size-2.5 rounded-[3px]"
                  style={{ background: `var(${CONTENT_TYPE_VAR[type]})` }}
                  aria-hidden
                />
                {TYPE_TAB[type]}
              </span>
              <TextIn
                id={`path-${type}`}
                label={`${TYPE_TAB[type]} library folder`}
                mono
                placeholder={fallbacks[type].libraryRoot}
                value={paths[type].libraryRoot}
                onChange={(v) => setPathField(type, 'libraryRoot', v)}
              />
              <TextIn
                id={`cat-${type}`}
                label={`${TYPE_TAB[type]} torrent category`}
                mono
                placeholder={fallbacks[type].qbtCategory}
                value={paths[type].qbtCategory}
                onChange={(v) => setPathField(type, 'qbtCategory', v)}
              />
            </div>
          ))}
        </SettingsCard>

        <SettingsCard
          title="After import"
          desc="Imported files are hardlinks or copies, so removing the torrent never touches your library."
          icon={FolderOpen}
        >
          <Row
            label="Remove torrents from the torrent client"
            help="Off by default: torrents keep seeding."
          >
            <SegEnd
              label="Cleanup policy"
              value={cleanup.mode}
              onChange={(mode) => setCleanup({ mode })}
              options={CLEANUP_MODES}
            />
          </Row>
          {cleanup.mode === 'after_ratio' && (
            <Row
              label="Seed until ratio"
              htmlFor="cleanup-ratio"
              help={ratioInvalid ? 'Enter a ratio greater than 0.' : undefined}
            >
              <div className="flex md:justify-end">
                <input
                  id="cleanup-ratio"
                  type="number"
                  min={0}
                  step="0.1"
                  aria-invalid={ratioInvalid || undefined}
                  value={cleanup.ratio ?? ''}
                  onChange={(e) =>
                    setCleanup({
                      ratio:
                        e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })
                  }
                  className={cn(
                    inputCls,
                    'font-mono md:w-[140px] md:text-right',
                    ratioInvalid && '!border-err',
                  )}
                />
              </div>
            </Row>
          )}
          {cleanup.mode === 'after_seed_time' && (
            <Row
              label="Seed time (minutes)"
              htmlFor="cleanup-seed"
              help={seedMinutesInvalid ? 'Enter a positive number of minutes.' : undefined}
            >
              <div className="flex md:justify-end">
                <input
                  id="cleanup-seed"
                  type="number"
                  min={1}
                  step="1"
                  aria-invalid={seedMinutesInvalid || undefined}
                  value={cleanup.seedMinutes ?? ''}
                  onChange={(e) =>
                    setCleanup({
                      seedMinutes:
                        e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })
                  }
                  className={cn(
                    inputCls,
                    'font-mono md:w-[140px] md:text-right',
                    seedMinutesInvalid && '!border-err',
                  )}
                />
              </div>
            </Row>
          )}
          <Row
            label="Also delete the downloaded files"
            help="Frees the space used by the download. If a library is on a different drive than the download folder, the import was a copy, so this reclaims that copy's source."
          >
            <ToggleEnd
              id="cleanup-delete"
              label="Delete downloaded files"
              on={cleanup.deleteFiles}
              onChange={(deleteFiles) => setCleanup({ deleteFiles })}
            />
          </Row>
        </SettingsCard>

        <SettingsCard
          title="Cover cache"
          desc="Saves library covers on the server so they load fast and survive source outages. Cached covers are purged when their item is removed."
          icon={ImageIcon}
        >
          <Row label="Cache library covers" help="Discover and search covers always load directly.">
            <ToggleEnd
              id="imgcache-enabled"
              label="Cache library covers"
              on={imageCache.enabled}
              onChange={(enabled) => setImageCache({ enabled })}
            />
          </Row>
          <Row
            label="Cache folder"
            htmlFor="imgcache-dir"
            help="Leave blank to use the default shown as the placeholder."
          >
            <TextIn
              id="imgcache-dir"
              mono
              placeholder={imageCacheDirDefault}
              value={imageCache.dir}
              onChange={(dir) => setImageCache({ dir })}
            />
          </Row>
        </SettingsCard>
      </Cards>
      <SaveBar
        dirty={d.dirty}
        error={error}
        saving={saving}
        onDiscard={d.reset}
        onSave={() => void save()}
      />
    </>
  );
}
