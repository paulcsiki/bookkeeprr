'use client';

import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Row, SaveBar, SettingsCard, TextIn } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';

type PublicUrlResponse = { url: string | null; effective: string };

const KEY = ['settings', 'public-url'] as const;
const INVALID = 'Use an address like https://books.example.com (no path).';

class InvalidUrlError extends Error {}

/** "Server address" card: the public URL agents and links use. */
export function PublicUrlForm(): React.JSX.Element {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<PublicUrlResponse> => {
      const r = await apiFetch('/api/settings/public-url');
      if (!r.ok) throw new Error('Could not load the server address');
      return (await r.json()) as PublicUrlResponse;
    },
  });
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const saved = query.data?.url ?? null;
  useEffect(() => {
    setValue(saved ?? '');
  }, [saved]);

  const save = useMutation({
    mutationFn: async (url: string | null): Promise<PublicUrlResponse> => {
      const r = await apiFetch('/api/settings/public-url', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (r.status === 422) throw new InvalidUrlError(INVALID);
      if (!r.ok) throw new Error('Could not save the server address');
      return (await r.json()) as PublicUrlResponse;
    },
    onSuccess: (data) => {
      setError(null);
      qc.setQueryData(KEY, data);
      // Re-sync the field even when the stored value did not change (e.g. a
      // trimmed save), so the save bar closes.
      setValue(data.url ?? '');
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ['mcp', 'setup-info'] });
      toast.success('Server address saved');
    },
    onError: (e: Error) => {
      setError(e.message);
      if (!(e instanceof InvalidUrlError)) toast.error(e.message);
    },
  });

  const dirty = query.data !== undefined && value !== (saved ?? '');

  function submit(): void {
    const trimmed = value.trim();
    save.mutate(trimmed === '' ? null : trimmed);
  }

  return (
    <>
      <SettingsCard
        title="Server address"
        desc="The address AI agents use to reach bookkeeprr. Leave empty to detect it from your reverse proxy."
        icon={Link2}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty) submit();
          }}
        >
          <Row
            label="Public URL"
            htmlFor="publicUrl"
            help={
              saved === null && query.data !== undefined ? (
                <>
                  Detected: <span className="font-mono">{query.data.effective}</span>
                </>
              ) : undefined
            }
          >
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <TextIn
                  id="publicUrl"
                  mono
                  placeholder="https://books.example.com"
                  value={value}
                  invalid={error !== null}
                  onChange={(v) => {
                    setValue(v);
                    setError(null);
                  }}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                className="h-10 rounded-lg"
                disabled={save.isPending || saved === null}
                onClick={() => save.mutate(null)}
              >
                Clear
              </Button>
            </div>
            {error !== null && (
              <p role="alert" className="mt-1.5 text-[12px] text-err">
                {error}
              </p>
            )}
          </Row>
        </form>
      </SettingsCard>
      <SaveBar
        dirty={dirty}
        saving={save.isPending}
        onDiscard={() => {
          setValue(saved ?? '');
          setError(null);
        }}
        onSave={submit}
      />
    </>
  );
}
