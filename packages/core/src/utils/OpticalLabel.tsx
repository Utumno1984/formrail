import type { ReactNode } from 'react';
import { cn } from './cn';

// Label typography for a plain-text label wrapped in `OpticalLabel`: size from the token, line-height 1.
// A line comment, not TSDoc: react-docgen-typescript turns any documented export of a .tsx file into a
// (props-less) component entry, and this is a class string (ticket #401).
export const OPTICAL_LABEL_TYPOGRAPHY = 'text-[length:var(--text-rop-label)] leading-none';

/**
 * Optical correction shared by Button and the filter-bar pill: the system font stack sits ~1px low
 * in its line box, so only the text node moves up 1px (`-top-px`). The host may set `line-height: 1`;
 * the label's own lines take the label line height again (`--text-rop-label--line-height`, 20px), so
 * a label that wraps keeps its lines apart, and `min-h-5` keeps the 20px line box the host's height
 * is tuned for: a one-line label is exactly as before (glyphs centred in 20px either way), the host's
 * box never changes. Never apply it to the host box or to icons.
 */
export function OpticalLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('relative -top-px grid min-h-5 min-w-0 content-center leading-[var(--text-rop-label--line-height)]', className)}>
      {children}
    </span>
  );
}
