import type { CSSProperties } from 'react';

/**
 * `data-rop-fluid` marks an element that has no width of its own: it is as wide as its parent (or a share of it), so
 * a parent sized by its content would give it none. The component that draws the element declares it, from its own
 * props; a parent (`DescriptionList`) only reads the attribute, never the styles. Internal, not part of the public API.
 *
 * `width` is the final one, props and `style` merged. A class can still set a width: it is not read here, so the
 * reader must also cope with a marked element that turns out to be narrower than the room it is given.
 */
export const fluidWidth = (width: CSSProperties['width']): '' | undefined =>
  width === undefined || (typeof width === 'string' && (/%/.test(width) || /^\s*(auto)?\s*$/.test(width))) ? '' : undefined;
