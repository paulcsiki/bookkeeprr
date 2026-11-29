import { useState } from 'react';
import { SwipeToDelete } from './SwipeToDelete';
import { QueueRow } from './QueueRow';
import { HistoryRow, downloadA11yLabel } from './HistoryRow';
import type { Download } from '@/api/schemas';

interface SwipeProps {
  download: Download;
  label: string;
  onDelete: () => void;
  secondary?: { label: string; onPress: () => void; testID: string };
}

/** In-flight row behind a swipe-to-cancel action. */
export function QueueSwipeRow({ download: d, label, onDelete }: SwipeProps) {
  return (
    <SwipeToDelete
      testID={`swipe-delete-${d.id}`}
      label={label}
      onDelete={onDelete}
      rowTestID={`queue-row-${d.id}`}
      accessibilityLabel={downloadA11yLabel(d)}
    >
      <QueueRow download={d} testID={null} />
    </SwipeToDelete>
  );
}

/**
 * History or blocked row behind swipe actions. Owns the row's expanded error
 * so the "Show full error" accessibility action and the visible reason chip
 * toggle the same state.
 */
export function HistorySwipeRow({ download: d, label, onDelete, secondary }: SwipeProps) {
  const [expanded, setExpanded] = useState(false);
  const toggle = () => setExpanded((v) => !v);
  return (
    <SwipeToDelete
      testID={`swipe-delete-${d.id}`}
      label={label}
      onDelete={onDelete}
      {...(secondary ? { secondary } : {})}
      {...(d.status === 'failed'
        ? { details: { label: expanded ? 'Hide full error' : 'Show full error', onPress: toggle } }
        : {})}
      rowTestID={`history-row-${d.id}`}
      accessibilityLabel={downloadA11yLabel(d)}
    >
      <HistoryRow download={d} expanded={expanded} onToggleExpanded={toggle} testID={null} />
    </SwipeToDelete>
  );
}
