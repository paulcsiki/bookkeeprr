'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type GranularityChoice = { switchToChapters: boolean; ownedThroughChapter?: number };

/** '' -> ok/undefined; a number >= 0 -> ok/number; anything else -> not ok. */
function parseThrough(raw: string): { ok: boolean; value?: number } {
  const t = raw.trim();
  if (t === '') return { ok: true };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false };
  return { ok: true, value: Number(t) };
}

export function GranularityChoiceDialog({
  open,
  ownedVolumeFiles,
  onChoose,
  onCancel,
}: {
  open: boolean;
  ownedVolumeFiles: number;
  onChoose: (choice: GranularityChoice) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [through, setThrough] = useState('');
  const parsed = parseThrough(through);

  // Never carry a previously typed chapter into a new prompt.
  useEffect(() => {
    if (open) setThrough('');
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display">Switch to chapters?</DialogTitle>
          <DialogDescription>
            bookkeeprr can&apos;t tell which chapters belong to which volume for this series, so
            Suwayomi chapters can never be bundled. Switch it to chapters?
          </DialogDescription>
        </DialogHeader>
        {ownedVolumeFiles > 0 && (
          <div className="space-y-2">
            <Label htmlFor="owned-through-chapter">Your volumes cover up to which chapter?</Label>
            <Input
              id="owned-through-chapter"
              className="font-mono"
              inputMode="decimal"
              placeholder="Leave blank if unsure"
              value={through}
              onChange={(e) => setThrough(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Chapters up to this number count as owned.{' '}
              <span className="font-mono">{ownedVolumeFiles}</span> volume file
              {ownedVolumeFiles === 1 ? '' : 's'} on disk.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onChoose({ switchToChapters: false })}>
            Keep volumes
          </Button>
          <Button
            disabled={!parsed.ok}
            onClick={() =>
              onChoose(
                ownedVolumeFiles > 0 && parsed.value !== undefined
                  ? { switchToChapters: true, ownedThroughChapter: parsed.value }
                  : { switchToChapters: true },
              )
            }
          >
            Switch to chapters
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
