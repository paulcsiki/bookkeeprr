/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const seen = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('sonner', () => ({
  Toaster: (props: Record<string, unknown>) => {
    seen.props = props;
    return null;
  },
}));
vi.mock('@bookkeeprr/ui', () => ({ useMode: () => ({ effectiveMode: 'dark' }) }));

import { Toaster } from '@/components/ui/sonner';

describe('Toaster', () => {
  it('keeps toasts clickable while a modal dialog sets body pointer-events: none', () => {
    render(<Toaster />);
    const opts = seen.props?.toastOptions as { style?: React.CSSProperties } | undefined;
    expect(opts?.style?.pointerEvents).toBe('auto');
  });
});
