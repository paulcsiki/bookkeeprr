'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Headphones,
  Library,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover, proxiedSrc } from '@/components/Cover';
import { useBreadcrumbLabel } from '@/components/shell/BreadcrumbLabels';
import { useAddDialog } from '@/components/add/AddDialogProvider';
import { CollectionWizard } from '@/components/library/CollectionWizard';
import { DialogShell } from '@/components/series/DialogShell';
import { EYEBROW, SolidBadge } from '@/components/series/atoms';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { cleanDescription } from '@/lib/format';
import type { BookSeriesEntry } from '@bookkeeprr/types';
import type { ContentType } from '@bookkeeprr/types/pure';

export type CollectionBook = BookSeriesEntry & {
  read: 'unread' | 'reading' | 'finished';
  /** 0..100 while reading. */
  pct: number | null;
  /** Reader link to resume, while reading. */
  resumeHref: string | null;
};

type Props = {
  id: number;
  name: string;
  contentType: ContentType;
  coverUrl: string | null | undefined;
  author?: string | null;
  totalBooks: number | null;
  memberCount: number;
  description: string | null;
  books: CollectionBook[];
  isAdmin?: boolean;
  cacheEnabled?: boolean;
};

type EditBody = { name?: string; description?: string | null; coverUrl?: string | null };

const INPUT =
  'h-10 w-full rounded-lg border border-input bg-sunken px-3 text-[14.5px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary';

/** The hero's primary action: continue the book in progress, else start the next unread one. */
export function collectionCta(
  books: readonly CollectionBook[],
): { href: string; label: string; detail: string } | null {
  const num = (b: CollectionBook, i: number): string => String(b.position ?? i + 1);
  const reading = books.findIndex((b) => b.owned && b.read === 'reading');
  if (reading >= 0) {
    const b = books[reading]!;
    return {
      href: b.resumeHref ?? `/library/${b.seriesId}`,
      label: `Continue book ${num(b, reading)}`,
      detail: [b.pct != null ? `${b.pct}%` : null, b.title].filter(Boolean).join(' · '),
    };
  }
  const next = books.findIndex((b) => b.owned && b.seriesId != null && b.read !== 'finished');
  if (next >= 0) {
    const b = books[next]!;
    return { href: `/library/${b.seriesId}`, label: `Start book ${num(b, next)}`, detail: b.title };
  }
  return null;
}

function EditDialog({
  open,
  onOpenChange,
  id,
  initialName,
  initialDescription,
  initialCoverUrl,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  id: number;
  initialName: string;
  initialDescription: string | null;
  initialCoverUrl: string | null | undefined;
  onSaved: (updated: { name: string; description: string | null; coverUrl: string | null }) => void;
}): React.JSX.Element {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription ?? '');
  const [coverUrl, setCoverUrl] = useState(initialCoverUrl ?? '');

  const mutation = useMutation({
    mutationFn: async () => {
      const body: EditBody = {};
      if (name.trim() !== initialName) body.name = name.trim();
      if ((description.trim() || null) !== (initialDescription || null)) {
        body.description = description.trim() || null;
      }
      if ((coverUrl.trim() || null) !== (initialCoverUrl ?? null)) {
        body.coverUrl = coverUrl.trim() || null;
      }
      if (Object.keys(body).length === 0)
        return { name, description: description || null, coverUrl: coverUrl || null };
      const r = await apiFetch(`/api/book-series/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const data = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(data.message ?? data.error ?? `HTTP ${r.status}`);
      }
      return {
        name: name.trim(),
        description: description.trim() || null,
        coverUrl: coverUrl.trim() || null,
      };
    },
    onSuccess: (result) => {
      toast.success('Collection updated');
      onSaved(result);
      onOpenChange(false);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Library}
      title="Edit collection"
      width={520}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 items-center rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || name.trim().length === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {mutation.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {mutation.isPending ? 'Saving...' : 'Save'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-5">
        <label className="block">
          <span className="text-[13.5px] font-medium text-foreground">Name</span>
          <input
            id="bs-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${INPUT} mt-1.5`}
          />
        </label>
        <label className="block">
          <span className="text-[13.5px] font-medium text-foreground">Description</span>
          <textarea
            id="bs-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            placeholder="Optional"
            className={`${INPUT} mt-1.5 h-auto resize-none py-2.5 leading-relaxed`}
          />
        </label>
        <label className="block">
          <span className="text-[13.5px] font-medium text-foreground">Cover image URL</span>
          <input
            id="bs-cover"
            value={coverUrl}
            onChange={(e) => setCoverUrl(e.target.value)}
            placeholder="https://"
            className={`${INPUT} mt-1.5 font-mono text-[13px]`}
          />
          <span className="mt-1.5 block text-[12.5px] text-muted-foreground">
            Leave blank to use the first book&apos;s cover.
          </span>
        </label>
      </div>
    </DialogShell>
  );
}

function BookTile({
  book,
  index,
  bookSeriesId,
  contentType,
  isAdmin,
}: {
  book: CollectionBook;
  index: number;
  bookSeriesId: number;
  contentType: ContentType;
  isAdmin: boolean;
}): React.JSX.Element {
  const { open: openAddDialog } = useAddDialog();
  const pos = `#${book.position ?? index + 1}`;
  const audio = contentType === 'audiobook';
  const posBadge = (muted: boolean) => (
    <span
      className={`absolute left-2 top-2 z-10 grid h-7 min-w-7 place-items-center rounded-full border border-border bg-card px-2 font-mono text-[12px] font-semibold ${muted ? 'text-muted-foreground' : 'text-foreground'}`}
    >
      {pos}
    </span>
  );

  if (book.owned && book.seriesId != null) {
    return (
      <div className="group min-w-0">
        <Link
          href={`/library/${book.seriesId}`}
          data-testid={`owned-book-${book.seriesId}`}
          className="relative block aspect-[2/3] w-full rounded-xl transition hover:-translate-y-1"
        >
          <div className="relative h-full w-full overflow-hidden rounded-xl shadow-lg shadow-black/30">
            <Cover
              className="absolute inset-0"
              src={book.coverUrl}
              contentType={contentType}
              title={book.title}
              alt={book.title}
            />
          </div>
          {posBadge(false)}
          {book.read === 'reading' && (
            <>
              <span className="absolute bottom-2 left-2">
                <SolidBadge tone="primary" icon={audio ? Headphones : BookOpen}>
                  {book.pct != null ? `${book.pct}%` : audio ? 'Listening' : 'Reading'}
                </SolidBadge>
              </span>
              {book.pct != null && (
                <span className="absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-b-xl bg-black/50">
                  <span className="block h-full bg-primary" style={{ width: `${book.pct}%` }} />
                </span>
              )}
            </>
          )}
          {book.read === 'finished' && (
            <span className="absolute bottom-2 left-2">
              <SolidBadge tone="ok" icon={Check}>
                {audio ? 'Listened' : 'Read'}
              </SolidBadge>
            </span>
          )}
        </Link>
        <div className="mt-3 line-clamp-2 text-[14.5px] font-medium leading-[20px] text-foreground">
          {book.title}
        </div>
      </div>
    );
  }

  // In the library but nothing on disk yet: never offer Add (it would duplicate the title).
  if (book.seriesId != null) {
    return (
      <div className="min-w-0">
        <Link
          href={`/library/${book.seriesId}`}
          data-testid="in-library-book"
          className="relative grid aspect-[2/3] w-full place-items-center rounded-xl border-2 border-dashed border-border bg-sunken transition hover:border-primary"
        >
          {posBadge(true)}
          <div className="flex flex-col items-center gap-2 px-4 text-center">
            <span className={EYEBROW}>In your library</span>
            <span className="text-[13px] text-muted-foreground">Not on disk yet</span>
            <span className="inline-flex items-center gap-1 text-[13px] font-medium text-primary">
              Open <ArrowUpRight className="size-3.5" aria-hidden />
            </span>
          </div>
        </Link>
        <div className="mt-3 line-clamp-2 text-[14.5px] font-medium leading-[20px] text-muted-foreground">
          {book.title}
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="relative grid aspect-[2/3] w-full place-items-center rounded-xl border-2 border-dashed border-border bg-sunken">
        {posBadge(true)}
        <div className="flex flex-col items-center gap-3 px-4 text-center">
          <span className={EYEBROW}>Not in your library</span>
          <button
            type="button"
            data-testid="missing-book-add"
            data-book-title={book.title}
            data-book-series-id={bookSeriesId}
            onClick={() =>
              openAddDialog({
                query: book.title,
                contentType,
                // Joining a collection is admin only; a member adds standalone.
                ...(isAdmin ? { bookSeriesId } : {}),
              })
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13.5px] font-semibold text-primary-foreground hover:brightness-110"
          >
            <Plus className="size-4" aria-hidden /> Add
          </button>
        </div>
      </div>
      <div className="mt-3 line-clamp-2 text-[14.5px] font-medium leading-[20px] text-muted-foreground">
        {book.title}
      </div>
    </div>
  );
}

export function BookSeriesDetailView({
  id,
  name,
  contentType,
  coverUrl,
  author = null,
  totalBooks,
  memberCount,
  description,
  books,
  isAdmin = false,
}: Props): React.JSX.Element {
  const [localName, setLocalName] = useState(name);
  const [localDescription, setLocalDescription] = useState(description);
  const [localCoverUrl, setLocalCoverUrl] = useState(coverUrl);
  const [editOpen, setEditOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const qc = useQueryClient();
  const router = useRouter();
  useBreadcrumbLabel(`/library/series/${id}`, localName);

  const total = Math.max(totalBooks ?? 0, books.length);
  const onDisk = books.filter((b) => b.owned).length;
  const readN = books.filter((b) => b.read === 'finished').length;
  const readingN = books.filter((b) => b.read === 'reading').length;
  const cta = collectionCta(books);
  const audio = contentType === 'audiobook';
  const stack = [0, 1, 2].map(
    (i) => (i === 0 ? (localCoverUrl ?? books[0]?.coverUrl) : books[i]?.coverUrl) ?? null,
  );
  const bg = proxiedSrc(localCoverUrl ?? null);

  const refreshMutation = useMutation({
    mutationFn: async () => {
      const r = await apiFetch(`/api/book-series/${id}/refresh`, { method: 'POST' });
      if (!r.ok && r.status !== 202) {
        const data = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(data.message ?? data.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: () => {
      toast.success('Refresh queued', { description: 'Book list and covers update shortly.' });
      void qc.invalidateQueries({ queryKey: ['book-series', id] });
      router.refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const r = await apiFetch(`/api/book-series/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(await errorMessage(r, 'Could not delete the collection'));
    },
    onSuccess: () => {
      toast.success('Collection deleted');
      void qc.invalidateQueries({ queryKey: ['book-series'] });
      void qc.invalidateQueries({ queryKey: ['library'] });
      router.push(`/library?type=${contentType}`);
      router.refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const memberTitles = books
    .filter((b): b is CollectionBook & { seriesId: number } => b.seriesId != null)
    .map((b) => ({ id: b.seriesId, title: b.title }));
  const canMatch = contentType === 'ebook' || contentType === 'audiobook';

  const desc = cleanDescription(localDescription);
  const ghostBtn =
    'inline-flex h-12 items-center gap-2 rounded-xl border border-border bg-elevated px-4 text-[14px] font-medium text-foreground hover:bg-hover disabled:opacity-60';

  return (
    <div
      className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 pb-16"
      data-testid="book-series-page"
    >
      <section className="relative overflow-hidden rounded-3xl border border-border bg-card">
        {bg && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={bg}
            alt=""
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-3xl"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-card/30 via-card/80 to-card" />
        <div className="relative flex flex-col gap-8 p-6 md:flex-row md:p-8">
          <div className="relative mx-auto h-[300px] w-[240px] shrink-0 md:mx-0" aria-hidden>
            {[2, 1, 0].map((i) => (
              <div
                key={i}
                className="absolute top-0 aspect-[2/3] w-[180px] overflow-hidden rounded-2xl shadow-2xl shadow-black/50"
                style={{
                  left: i * 26,
                  transform: `translateY(${i * 10}px) rotate(${i * 3}deg)`,
                  zIndex: 3 - i,
                }}
              >
                <Cover
                  className="absolute inset-0"
                  src={stack[i]}
                  contentType={contentType}
                  alt=""
                  hideType
                />
              </div>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2">
              <ContentTypePill type={contentType} />
              <span className="font-mono text-[12px] uppercase tracking-[0.12em] text-muted-foreground">
                Collection · {total} {total === 1 ? 'book' : 'books'}
              </span>
            </div>
            <h1 className="mt-3 font-display text-[34px] font-semibold leading-[1.05] tracking-[-0.03em] md:text-[44px]">
              {localName}
            </h1>
            {author && <div className="mt-1 text-[15px] text-foreground/85">{author}</div>}
            {desc && (
              <p className="mt-4 line-clamp-3 max-w-[760px] whitespace-pre-line text-[15px] leading-relaxed text-muted-foreground">
                {desc}
              </p>
            )}
            {books.length > 0 && (
              <div className="mt-5 max-w-[420px]">
                <div className="mb-1.5 flex justify-between gap-3 font-mono text-[12.5px] text-muted-foreground">
                  <span>
                    {onDisk} of {books.length} on disk
                  </span>
                  <span>
                    {readN} {audio ? 'listened' : 'read'} · {readingN} in progress
                  </span>
                </div>
                <div className="flex gap-1" aria-hidden>
                  {books.map((b, i) => (
                    <span
                      key={i}
                      className={`h-2 flex-1 rounded-full ${b.owned ? 'bg-primary' : 'border border-dashed border-border'}`}
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="mt-auto flex flex-wrap gap-2 pt-6">
              {cta && (
                <Link
                  href={cta.href}
                  className="flex h-12 items-center gap-3 rounded-xl bg-primary pl-3 pr-5 text-primary-foreground shadow-xl shadow-black/30 hover:brightness-110"
                >
                  {audio ? (
                    <Headphones className="size-5" aria-hidden />
                  ) : (
                    <BookOpen className="size-5" aria-hidden />
                  )}
                  <span className="text-left">
                    <span className="block text-[15px] font-semibold leading-tight">
                      {cta.label}
                    </span>
                    <span className="block max-w-[260px] truncate font-mono text-[11.5px] opacity-80">
                      {cta.detail}
                    </span>
                  </span>
                </Link>
              )}
              {isAdmin && (
                <>
                  <button type="button" className={ghostBtn} onClick={() => setEditOpen(true)}>
                    <Pencil className="size-4" aria-hidden /> Edit
                  </button>
                  <button
                    type="button"
                    className={ghostBtn}
                    onClick={() => refreshMutation.mutate()}
                    disabled={refreshMutation.isPending}
                  >
                    {refreshMutation.isPending ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                    ) : (
                      <RefreshCw className="size-4" aria-hidden />
                    )}
                    Refresh
                  </button>
                  {canMatch && (
                    <button
                      type="button"
                      className={ghostBtn}
                      data-testid="bs-match"
                      onClick={() => setMatchOpen(true)}
                    >
                      <Wand2 className="size-4" aria-hidden /> Match to provider
                    </button>
                  )}
                  <Link href={`/library?type=${contentType}`} className={ghostBtn}>
                    Manage titles
                  </Link>
                  <button
                    type="button"
                    className={ghostBtn}
                    data-testid="bs-delete"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 className="size-4" aria-hidden /> Delete
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-5 flex items-baseline gap-3">
          <h2 className="font-display text-[22px] font-semibold">Books</h2>
          <span className="font-mono text-[13px] text-muted-foreground">in reading order</span>
        </div>
        {books.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">
            No books found in this collection yet.
          </p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-8 md:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
            {books.map((book, i) => (
              <BookTile
                key={book.seriesId != null ? `s-${book.seriesId}` : `e-${i}`}
                book={book}
                index={i}
                bookSeriesId={id}
                contentType={contentType}
                isAdmin={isAdmin}
              />
            ))}
          </div>
        )}
      </section>

      {isAdmin && canMatch && (
        <CollectionWizard
          open={matchOpen}
          onOpenChange={setMatchOpen}
          mode="match"
          contentType={contentType as 'ebook' | 'audiobook'}
          titles={memberTitles}
          current={{ id, name: localName, description: localDescription, coverUrl: localCoverUrl }}
        />
      )}
      {isAdmin && (
        <DialogShell
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          icon={Trash2}
          tone="danger"
          title={`Delete ${localName}?`}
          sub={`The ${memberCount} ${memberCount === 1 ? 'book stays' : 'books stay'} in your library.`}
          width={460}
          footer={
            <>
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                className="inline-flex h-8 items-center rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="bs-delete-confirm"
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-40"
                style={{ background: 'var(--color-err)', color: 'var(--color-status-foreground)' }}
              >
                {deleteMutation.isPending && (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                )}
                Delete collection
              </button>
            </>
          }
        >
          <p className="px-5 py-5 text-[13.5px] text-muted-foreground">
            Only the grouping is removed. Titles are not deleted, and titles that were grouped
            automatically will not be grouped again by automatic detection.
          </p>
        </DialogShell>
      )}
      {isAdmin && (
        <EditDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          id={id}
          initialName={localName}
          initialDescription={localDescription}
          initialCoverUrl={localCoverUrl}
          onSaved={(updated) => {
            setLocalName(updated.name);
            setLocalDescription(updated.description);
            setLocalCoverUrl(updated.coverUrl);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
