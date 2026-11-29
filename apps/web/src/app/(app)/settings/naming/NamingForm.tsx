'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { promptRenameFiles, RENAME_ALL_HREF } from '@/components/library/rename-prompt';
import { FileText, RotateCcw } from 'lucide-react';
import { CONTENT_TYPE_VAR, Skeleton } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Cards,
  CardBody,
  MemberReadOnly,
  Row,
  SaveBar,
  SettingsCard,
  inputCls,
  useDraft,
} from '@/components/settings/ui';
import {
  render,
  validateTemplate,
  type NamingContext,
  type ContentType as NamingContentType,
} from '@/server/naming/engine';
import { NAMING_DEFAULTS_BY_TYPE, NAMING_KEYS, type NamingKey } from '@/server/naming/defaults';
import { namingSampleFor } from '@bookkeeprr/logic';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';

type Props = {
  initial: Record<NamingKey, string>;
  contentType: ContentType;
  /** Effective library folder for this content type (shown in the example path). */
  libraryRoot?: string;
  /** Members may read the templates but only admins can change them. */
  readOnly?: boolean;
};

const TYPE_TAB: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  light_novel: 'Light novels',
  ebook: 'eBooks',
  audiobook: 'Audiobooks',
};

const KEY_LABEL: Record<NamingKey, string> = {
  series_folder: 'Series folder',
  volume_subfolder: 'Volume subfolder',
  volume: 'Volume file',
  chapter: 'Chapter file',
  batch: 'Chapter batch file',
};

const CONTENT_TYPE: Record<NamingKey, NamingContentType> = {
  series_folder: 'folder',
  volume_subfolder: 'folder',
  volume: 'volume',
  chapter: 'chapter',
  batch: 'batch',
};

/** Tokens offered for insertion. `{group_path}` comes first: it is the library-group token. */
const TOKENS: { tok: string; caption?: string }[] = [
  { tok: '{group_path}', caption: 'library group folders' },
  { tok: '{series_title}' },
  { tok: '{series_year}' },
  { tok: '{author}' },
  { tok: '{publisher}' },
  { tok: '{group}', caption: 'release group' },
  { tok: '{language}' },
  { tok: '{volume}' },
  { tok: '{chapter}' },
  { tok: '{chapter_range}' },
  { tok: '{ext}' },
];

function previewFor(
  key: NamingKey,
  template: string,
  fixture: NamingContext,
): { ok: true; preview: string } | { ok: false; error: string } {
  const v = validateTemplate(template, CONTENT_TYPE[key]);
  if (!v.ok) return { ok: false, error: v.error };
  try {
    const ctx: NamingContext = {
      ...fixture,
      target:
        key === 'volume'
          ? { volume: fixture.target.volume }
          : key === 'chapter'
            ? { chapter: fixture.target.chapter }
            : key === 'batch'
              ? { chapterRange: fixture.target.chapterRange }
              : {},
    };
    return { ok: true, preview: render(template, ctx) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** True for template keys that produce folder paths (may contain {group_path}). */
const FOLDER_KEYS = new Set<NamingKey>(['series_folder', 'volume_subfolder']);

export function NamingForm({
  initial,
  contentType,
  libraryRoot,
  readOnly = false,
}: Props): React.JSX.Element {
  const router = useRouter();
  // `base` is the saved baseline; a successful save commits the draft into it.
  const d = useDraft<Record<NamingKey, string>>(initial);
  const values = d.v;
  const [isPending, startTransition] = useTransition();
  // The content type the user wants to switch to, pending discard confirmation.
  const [pendingSwitch, setPendingSwitch] = useState<ContentType | null>(null);
  // Token insertion targets the last focused template input at its caret.
  const inputs = useRef<Partial<Record<NamingKey, HTMLInputElement | null>>>({});
  const focused = useRef<NamingKey>('series_folder');
  // The preview renders a sample release of this content type (an EPUB for
  // ebooks, an M4B for audiobooks, ...), shared with the mobile app.
  const sample = namingSampleFor(contentType);
  const sampleUngrouped = namingSampleFor(contentType, { ungrouped: true });

  const allValid = useMemo(() => {
    for (const key of NAMING_KEYS) {
      if (key === 'volume_subfolder' && values[key] === '') continue;
      if (!previewFor(key, values[key], sample).ok) return false;
    }
    return true;
  }, [values, sample]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const r = await apiFetch(`/api/settings/naming?contentType=${contentType}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ templates: values }),
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        throw new Error((b as { error?: string }).error ?? `HTTP ${r.status}`);
      }
      return (await r.json().catch(() => ({}))) as { misplacedFiles?: number };
    },
    onSuccess: (body) => {
      // Re-baseline so the form is clean again.
      d.commit(values);
      toast.success('Saved');
      promptRenameFiles(body.misplacedFiles, RENAME_ALL_HREF, (h) => router.push(h));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function navigateTo(next: ContentType): void {
    startTransition(() => {
      router.push(`/settings/naming?contentType=${next}`);
    });
  }

  function handleSelect(next: ContentType): void {
    if (next === contentType) return;
    if (d.dirty) {
      setPendingSwitch(next);
      return;
    }
    navigateTo(next);
  }

  function insertToken(tok: string): void {
    const key = focused.current;
    const el = inputs.current[key];
    const cur = values[key];
    const start = el?.selectionStart ?? cur.length;
    const end = el?.selectionEnd ?? cur.length;
    const next = cur.slice(0, start) + tok + cur.slice(end);
    d.set((prev) => ({ ...prev, [key]: next }));
    requestAnimationFrame(() => {
      const target = inputs.current[key];
      if (!target) return;
      target.focus();
      const caret = start + tok.length;
      target.setSelectionRange(caret, caret);
    });
  }

  const folderPreview = previewFor('series_folder', values.series_folder, sample);
  const subPreview =
    values.volume_subfolder !== ''
      ? previewFor('volume_subfolder', values.volume_subfolder, sample)
      : null;
  const filePreview = previewFor('volume', values.volume, sample);
  const root = (libraryRoot ?? '').replace(/\/+$/, '');

  return (
    <>
      <Cards>
        <div role="radiogroup" aria-label="Content type" className="flex flex-wrap gap-1">
          {CONTENT_TYPES.map((t) => {
            const on = t === contentType;
            return (
              <button
                key={t}
                id={`ct-${t}`}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => handleSelect(t)}
                className={cn(
                  'flex h-9 items-center gap-2 rounded-lg px-3 text-[14px] font-medium transition-colors',
                  on
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-hover hover:text-foreground',
                )}
              >
                <span
                  className="size-2.5 rounded-[3px]"
                  style={{ background: `var(${CONTENT_TYPE_VAR[t]})` }}
                  aria-hidden
                />
                {TYPE_TAB[t]}
              </button>
            );
          })}
        </div>

        <MemberReadOnly readOnly={readOnly}>
          <Cards>
            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="mb-2 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Example result
              </div>
              {folderPreview.ok && filePreview.ok && (!subPreview || subPreview.ok) ? (
                <div
                  className="break-all font-mono text-[14px] leading-relaxed"
                  data-testid="naming-example"
                >
                  {root && <span className="text-muted-foreground">{root}/</span>}
                  <span className="text-primary">{folderPreview.preview}</span>
                  <span className="text-muted-foreground">/</span>
                  {subPreview?.ok && subPreview.preview && (
                    <>
                      <span className="text-primary">{subPreview.preview}</span>
                      <span className="text-muted-foreground">/</span>
                    </>
                  )}
                  <span className="text-foreground">{filePreview.preview}</span>
                </div>
              ) : (
                <div className="text-[13.5px] text-err">
                  Fix the template errors to see an example.
                </div>
              )}
            </section>

            <SettingsCard
              title="Templates"
              desc="Rendered for each release at import time; all paths are sanitized at the end (illegal characters stripped). Click a token below to insert it where your cursor is."
              icon={FileText}
              right={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => d.set({ ...NAMING_DEFAULTS_BY_TYPE[contentType] })}
                >
                  <RotateCcw aria-hidden /> Reset to defaults
                </Button>
              }
            >
              {NAMING_KEYS.map((key) => {
                if (isPending) {
                  return (
                    <div key={key} className="space-y-2 px-5 py-4">
                      <Skeleton variant="line" width="40%" height={16} />
                      <Skeleton variant="line" width="100%" height={36} />
                      <Skeleton variant="line" width="60%" height={14} />
                    </div>
                  );
                }
                const skipped = key === 'volume_subfolder' && values[key] === '';
                const preview = previewFor(key, values[key], sample);
                const isFolder = FOLDER_KEYS.has(key);
                const hasGroupPath = values[key].includes('{group_path}');
                const previewUngrouped =
                  isFolder && hasGroupPath ? previewFor(key, values[key], sampleUngrouped) : null;
                const invalid = !skipped && !preview.ok;
                return (
                  <Row
                    key={key}
                    stack
                    htmlFor={key}
                    label={KEY_LABEL[key]}
                    help={
                      <span className="font-mono">
                        naming.{contentType}.{key}
                      </span>
                    }
                  >
                    <input
                      id={key}
                      ref={(el) => {
                        inputs.current[key] = el;
                      }}
                      value={values[key]}
                      onFocus={() => {
                        focused.current = key;
                      }}
                      onChange={(e) => d.set((v) => ({ ...v, [key]: e.target.value }))}
                      aria-invalid={invalid || undefined}
                      placeholder={key === 'volume_subfolder' ? 'Leave empty to skip' : undefined}
                      className={cn(inputCls, 'font-mono text-[13.5px]', invalid && '!border-err')}
                    />
                    <div className="mt-1.5 font-mono text-[12.5px] text-muted-foreground">
                      {skipped ? (
                        'Skipped'
                      ) : preview.ok ? (
                        isFolder && hasGroupPath ? (
                          <div className="space-y-0.5">
                            <div>
                              grouped:{' '}
                              <span className="text-ok">{preview.preview || '(empty)'}</span>
                            </div>
                            {previewUngrouped?.ok && (
                              <div>
                                ungrouped:{' '}
                                <span className="text-foreground">
                                  {previewUngrouped.preview || '(empty)'}
                                </span>
                                <span className="ml-1 font-sans text-muted-foreground/70">
                                  (empty token collapses, no stray slash)
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            Preview:{' '}
                            <span className="text-foreground">{preview.preview || '(empty)'}</span>
                          </>
                        )
                      ) : (
                        <span className="text-err">Error: {preview.error}</span>
                      )}
                    </div>
                  </Row>
                );
              })}
              <CardBody>
                <div className="mb-2 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  Tokens
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TOKENS.map(({ tok, caption }) => (
                    <button
                      key={tok}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertToken(tok)}
                      aria-label={`Insert ${tok}`}
                      className={cn(
                        'inline-flex h-7 items-baseline gap-1 rounded-md border bg-elevated px-2 pt-[5px] font-mono text-[12px] text-foreground transition-colors hover:border-primary',
                        tok === '{group_path}' ? 'border-primary text-primary' : 'border-border',
                      )}
                    >
                      {tok}
                      {caption && (
                        <span className="font-sans text-[10.5px] text-muted-foreground">
                          {caption}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
                  <span className="font-mono text-foreground">{'{group_path}'}</span> renders the
                  series&apos; library group as a folder path (e.g.{' '}
                  <span className="font-mono">Engineering/Architecture</span>). Nested groups become
                  nested directories, and it is empty for ungrouped series: the surrounding slash
                  collapses automatically. It is distinct from{' '}
                  <span className="font-mono text-foreground">{'{group}'}</span>, the release group.
                  Moving a series between groups re-routes its folder on the next rename.{' '}
                  <span className="font-mono text-foreground">:00</span> pads numbers, e.g.{' '}
                  <span className="font-mono">{'{volume:00}'}</span>.
                </p>
              </CardBody>
            </SettingsCard>
          </Cards>
        </MemberReadOnly>
      </Cards>

      <SaveBar
        dirty={d.dirty}
        error={allValid ? null : 'Fix the template errors before saving'}
        saving={saveMutation.isPending || isPending}
        onDiscard={d.reset}
        onSave={() => saveMutation.mutate()}
      />

      <AlertDialog
        open={pendingSwitch !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSwitch(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved template changes?</AlertDialogTitle>
            <AlertDialogDescription>
              You&apos;ve edited templates for {TYPE_TAB[contentType]} but haven&apos;t saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const next = pendingSwitch;
                setPendingSwitch(null);
                if (next) navigateTo(next);
              }}
            >
              Discard & switch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
