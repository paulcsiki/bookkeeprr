/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ContentTypePill } from '@bookkeeprr/ui';

describe('ContentTypePill', () => {
  it('outline variant keeps the opaque card fill (default)', () => {
    render(<ContentTypePill type="manga" />);
    const pill = screen.getByText('Manga');
    expect(pill.getAttribute('data-variant')).toBe('outline');
    expect(pill.style.backgroundColor).toBe('var(--color-card)');
  });

  it('solid variant fills with the type accent and dark ink', () => {
    render(<ContentTypePill type="audiobook" variant="solid" size="xs" />);
    const pill = screen.getByText('Audio');
    expect(pill.getAttribute('data-variant')).toBe('solid');
    expect(pill.style.backgroundColor).toBe('var(--color-audio)');
    expect(pill.style.color).toBe('var(--color-status-foreground)');
    expect(pill.className).toContain('h-[18px]');
  });
});
