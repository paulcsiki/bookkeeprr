'use client';

import { CircleCheck, FolderCog, FolderOpen, Loader2, RefreshCw, X } from 'lucide-react';
import { CONTENT_TYPE_VAR } from '@bookkeeprr/ui';
import type { ContentType } from '@bookkeeprr/types';
import type { FirstRunPaths, PathStatus } from '@/server/first-run/paths';
import { Field, ObBtn, ObInput, StatusPill, StepEyebrow, StepLede, StepTitle } from '../primitives';

/** Default per-type subfolders under the library folder (server: content-type/paths.ts). */
const SUBFOLDERS: [ContentType, string, string][] = [
  ['manga', 'Manga', 'comics'],
  ['comic', 'Comics', 'comics'],
  ['light_novel', 'Light novels', 'books'],
  ['ebook', 'eBooks', 'books'],
  ['audiobook', 'Audiobooks', 'audiobooks'],
];

export type StorageState = {
  paths: FirstRunPaths;
  mediaInput: string;
  /** The library path (trimmed) the current `paths.mediaRoot.status` was checked for. */
  checkedPath: string;
  checking: boolean;
};

function pathPill(status: PathStatus): React.JSX.Element {
  if (status === 'writable') return <StatusPill tone="ok">Writable</StatusPill>;
  if (status === 'missing') return <StatusPill tone="err">Missing</StatusPill>;
  return <StatusPill tone="err">Not writable</StatusPill>;
}

function problem(path: string, status: PathStatus): string {
  return status === 'missing'
    ? `${path} doesn't exist. Check the volume mount, then check again.`
    : `bookkeeprr can't write to ${path}. Check the volume mount and folder permissions, then check again.`;
}

/** Why Continue is disabled on the storage step, or null when it can go. */
export function storageBlockedReason(s: StorageState): string | null {
  if (s.paths.configDir.status !== 'writable') return 'The app data folder needs to be writable';
  if (!s.paths.mediaEnvSet && s.mediaInput.trim() !== s.checkedPath)
    return 'Check the library folder first';
  if (s.paths.mediaRoot.status !== 'writable') return 'The library folder needs to be writable';
  return null;
}

type Props = {
  state: StorageState;
  onMediaInput: (v: string) => void;
  onCheck: () => void;
};

export function StorageStep({ state, onMediaInput, onCheck }: Props): React.JSX.Element {
  const { paths, mediaInput, checkedPath, checking } = state;
  const editable = !paths.mediaEnvSet;
  const media = editable ? mediaInput : paths.mediaRoot.path;
  const unchecked = editable && mediaInput.trim() !== checkedPath;
  const mediaStatus = paths.mediaRoot.status;
  const mediaOk = !unchecked && mediaStatus === 'writable';
  const root = media.replace(/\/+$/, '') || '';

  return (
    <div className="max-w-[640px]">
      <StepEyebrow n={3} />
      <StepTitle>Where your files live</StepTitle>
      <StepLede>
        Point bookkeeprr at the folder your library is mounted in. Each type gets its own subfolder,
        and you can change them later in Settings, Storage.
      </StepLede>

      <div className="mt-7 flex flex-col gap-4">
        <div
          className="flex items-center gap-3 rounded-xl border border-border bg-[var(--color-elevated)] p-3.5"
          data-testid="app-data-row"
        >
          <FolderCog className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium">App data</div>
            <div className="truncate font-mono text-[12.5px] text-muted-foreground">
              {paths.configDir.path}
            </div>
            <div className="text-[12px] text-muted-foreground">
              Database, backups and logs. Set by BOOKKEEPRR_CONFIG_DIR.
            </div>
          </div>
          {pathPill(paths.configDir.status)}
        </div>
        {paths.configDir.status !== 'writable' && (
          <p className="-mt-2 text-[12.5px] text-[var(--color-err)]">
            {problem(paths.configDir.path, paths.configDir.status)}
          </p>
        )}

        {editable ? (
          <Field
            label="Library folder"
            htmlFor="media-root"
            error={
              !unchecked && !checking && mediaStatus !== 'writable'
                ? problem(checkedPath, mediaStatus)
                : null
            }
            hint="Usually the folder you mounted into the container, like /media."
          >
            <div className="flex gap-2">
              <ObInput
                id="media-root"
                value={mediaInput}
                mono
                onChange={onMediaInput}
                placeholder="/media"
                invalid={!unchecked && mediaStatus !== 'writable'}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onCheck();
                  }
                }}
              />
              <ObBtn
                variant="outline"
                onClick={onCheck}
                disabled={checking || mediaInput.trim() === ''}
              >
                {checking ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <RefreshCw aria-hidden />
                )}
                Check
              </ObBtn>
            </div>
          </Field>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-xl border border-border bg-[var(--color-elevated)] p-3.5">
              <FolderOpen className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium">Library folder</div>
                <div className="truncate font-mono text-[12.5px] text-muted-foreground">
                  {paths.mediaRoot.path}
                </div>
                <div className="text-[12px] text-muted-foreground">
                  Set by BOOKKEEPRR_MEDIA_ROOT.
                </div>
              </div>
              {pathPill(mediaStatus)}
            </div>
            {mediaStatus !== 'writable' && (
              <p className="-mt-2 text-[12.5px] text-[var(--color-err)]">
                {problem(paths.mediaRoot.path, mediaStatus)}
              </p>
            )}
          </>
        )}

        <ul className="overflow-hidden rounded-xl border border-border" aria-label="Subfolders">
          {SUBFOLDERS.map(([type, label, sub]) => (
            <li
              key={type}
              className="flex items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-t-0"
            >
              <span
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ background: `var(${CONTENT_TYPE_VAR[type]})` }}
                aria-hidden
              />
              <span className="w-[96px] shrink-0 text-[13.5px] sm:w-[110px]">{label}</span>
              <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-muted-foreground">
                {root}/{sub}
              </code>
              {checking || unchecked ? (
                checking ? (
                  <Loader2
                    className="size-4 animate-spin text-muted-foreground"
                    aria-label="Checking"
                  />
                ) : (
                  <span
                    className="size-4 rounded-full border-2 border-input"
                    aria-label="Not checked"
                  />
                )
              ) : mediaOk ? (
                <CircleCheck className="size-4 text-[var(--color-ok)]" aria-label="Writable" />
              ) : (
                <X className="size-4 text-[var(--color-err)]" aria-label="Not writable" />
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
