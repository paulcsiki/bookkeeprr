'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Trash2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { DialogShell } from './DialogShell';

/** Delete a series, optionally with its files; the title must be typed to confirm. */
export function DeleteSeriesDialog({
  seriesId,
  title,
  open,
  onOpenChange,
}: {
  seriesId: number;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const router = useRouter();
  const qc = useQueryClient();
  const [files, setFiles] = useState(true);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (open) {
      setFiles(true);
      setTyped('');
    }
  }, [open]);

  const del = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/series/${seriesId}?deleteFiles=${files ? 'true' : 'false'}`,
        {
          method: 'DELETE',
        },
      );
      if (!res.ok) {
        // Failed file deletion (500) carries { error, detail } explaining which paths failed.
        let detail = '';
        try {
          const body = (await res.json()) as { error?: string; detail?: string };
          detail = body.detail ?? body.error ?? '';
        } catch {
          /* non-JSON body: status only */
        }
        throw new Error(
          detail ? `Delete failed (${res.status}): ${detail}` : `Delete failed (${res.status})`,
        );
      }
    },
    onSuccess: () => {
      toast.success(`Deleted "${title}"`, {
        description: files ? 'Files removed from disk.' : 'Files kept on disk.',
      });
      void qc.invalidateQueries({ queryKey: ['series'] });
      onOpenChange(false);
      router.push('/library');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Trash2}
      tone="danger"
      title="Delete this series?"
      width={480}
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
            disabled={typed !== title || del.isPending}
            onClick={() => del.mutate()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-40"
            style={{ background: 'var(--color-err)', color: 'var(--color-status-foreground)' }}
          >
            {del.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {del.isPending ? 'Deleting...' : files ? 'Delete series and files' : 'Delete series'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-5">
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5">
          <input
            type="checkbox"
            checked={files}
            onChange={(e) => setFiles(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--color-err)]"
          />
          <span>
            <span className="block text-[14.5px] font-medium text-foreground">
              Also delete files from disk
            </span>
            <span className="mt-0.5 block text-[13px] text-muted-foreground">
              {files
                ? 'The folder, its files and their torrents in the torrent client are removed.'
                : 'Only the library entry goes. Files on disk stay where they are.'}
            </span>
          </span>
        </label>
        <label className="block">
          <span className="text-[13.5px] font-medium text-foreground">
            Type <span className="font-semibold">{title}</span> to confirm
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={title}
            aria-label="Type the series title to confirm"
            className="mt-1.5 h-10 w-full rounded-lg border border-input bg-sunken px-3 text-[14.5px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-[var(--color-err)]"
          />
        </label>
      </div>
    </DialogShell>
  );
}
