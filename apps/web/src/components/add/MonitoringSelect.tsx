'use client';

import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { AddMonitoring } from './add-toast-copy';

const LABEL: Record<AddMonitoring, string> = {
  all: 'All',
  missing: 'Missing only',
  future: 'Future only',
  none: 'None',
};

/** Monitoring modes that make sense for a content type when adding. */
export function monitoringOptionsFor(single: boolean): AddMonitoring[] {
  // A single book has nothing "missing" or "future" to track.
  return single ? ['all', 'none'] : ['all', 'missing', 'future', 'none'];
}

/**
 * Monitoring control for the add sheets. Multi-unit series (manga, comics,
 * light novels) offer All / Missing only / Future only / None; single books
 * (ebooks, audiobooks) offer All / None.
 */
export function MonitoringSelect({
  value,
  onChange,
  single = false,
  id = 'add-monitoring',
}: {
  value: AddMonitoring;
  onChange: (v: AddMonitoring) => void;
  single?: boolean;
  id?: string;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Monitoring</Label>
      <Select value={value} onValueChange={(v) => onChange(v as AddMonitoring)}>
        <SelectTrigger id={id} aria-label="Monitoring">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {monitoringOptionsFor(single).map((m) => (
            <SelectItem key={m} value={m}>
              {LABEL[m]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
