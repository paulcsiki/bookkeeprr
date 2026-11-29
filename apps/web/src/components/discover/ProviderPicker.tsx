'use client';

import type { ContentType } from '@bookkeeprr/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { providerServes, type DiscoverProvider } from '@/server/discover/providers';
import type { DiscoverSource } from './api';

export function ProviderPicker({
  value,
  onChange,
  providers,
  contentType,
}: {
  value: DiscoverProvider | 'all';
  onChange: (p: DiscoverProvider | 'all') => void;
  providers: DiscoverSource[];
  contentType: ContentType | 'all';
}): React.JSX.Element {
  const offered = providers.filter(
    (p) => p.enabled && p.configured && providerServes(p.id, contentType),
  );
  // Suwayomi always sits last.
  const ordered = [
    ...offered.filter((p) => p.id !== 'suwayomi'),
    ...offered.filter((p) => p.id === 'suwayomi'),
  ];
  return (
    <Select value={value} onValueChange={(v) => onChange(v as DiscoverProvider | 'all')}>
      <SelectTrigger className="w-44" aria-label="Provider">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All providers</SelectItem>
        {ordered.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
