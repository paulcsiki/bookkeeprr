import { afterAll, beforeAll } from 'vitest';

/**
 * jsdom has no layout engine, so every element reports 0 for its sizes and
 * @tanstack/react-virtual renders no rows. Stub the box sizes the virtualizer
 * reads on HTMLElement.prototype for the duration of the calling test file.
 *
 * Both properties are stubbed on purpose: virtual-core <=3.13 sized the scroll
 * container from offsetHeight, 3.19+ reads clientHeight (item measurement still
 * uses offsetHeight). See docs/dependency-notes.md.
 */
export function stubElementHeight(px: number): void {
  const props = ['offsetHeight', 'clientHeight'] as const;
  const originals = new Map<string, PropertyDescriptor | undefined>();
  beforeAll(() => {
    for (const prop of props) {
      originals.set(prop, Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop));
      Object.defineProperty(HTMLElement.prototype, prop, {
        configurable: true,
        get() {
          return px;
        },
      });
    }
  });
  afterAll(() => {
    for (const prop of props) {
      const original = originals.get(prop);
      if (original) Object.defineProperty(HTMLElement.prototype, prop, original);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop];
    }
  });
}
