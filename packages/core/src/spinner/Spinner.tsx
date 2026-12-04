import { forwardRef, useEffect, useRef, type HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

// Full literals (Tailwind scan). The pixel values live in tokens.css (`--icon-rop-*`).
// Each size only defines `--rop-spinner-size`; the box AND the alignment length both read it, so a
// custom size set through the variable moves the alignment with the box.
const SIZE_CLASS: Record<SpinnerSize, string> = {
  xs: '[--rop-spinner-size:var(--icon-rop-xs)]',
  sm: '[--rop-spinner-size:var(--icon-rop-sm)]',
  md: '[--rop-spinner-size:var(--icon-rop-md)]',
  lg: '[--rop-spinner-size:var(--icon-rop-lg)]',
  xl: '[--rop-spinner-size:var(--icon-rop-xl)]',
};

// ONE `align-*` class reads `--rop-spinner-align` (two `align-*` classes, one behind `supports-`,
// would leave the variant behind when a consumer's top-alignment class replaces the other, and the variant
// would win in the compiled CSS). The box (whose baseline is its bottom edge) is raised by
// 0.5cap - size/2, so its centre lands on baseline - 0.5cap, the middle of the capitals, whatever
// the font. `cap` is not supported before Safari 17.2: 0.35em (~0.5cap) there.
const BOX_CLASS =
  'relative inline-block shrink-0 size-(--rop-spinner-size) align-(--rop-spinner-align) [--rop-spinner-align:calc(0.35em-var(--rop-spinner-size)/2)] supports-[top:1cap]:[--rop-spinner-align:calc(0.5cap-var(--rop-spinner-size)/2)]';

export interface SpinnerProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, 'children' | 'role' | 'aria-hidden' | 'aria-live' | 'aria-atomic'> {
  /**
   * Side of the square box, from the icon scale (`--icon-rop-*`). For a side outside the scale set
   * the `--rop-spinner-size` custom property on the spinner (see the component description).
   */
  size?: SpinnerSize;
  /**
   * Text announced to assistive technology (announced mode only). An empty label
   * leaves the region empty and logs an error in development.
   */
  label?: string;
  /**
   * Decorative mode: `aria-hidden`, no role and no text. Use it inside a button or a container that
   * already communicates the busy state (e.g. `aria-busy`).
   */
  decorative?: boolean;
}

/**
 * Loading indicator of unknown duration: an inline SVG that inherits the text colour (`currentColor`)
 * and rotates under `motion-safe:` only (a static ring-with-arc under `prefers-reduced-motion`).
 *
 * Vertical position: inline in a line of text it is centred on the capital letters of that line; anywhere
 * else (flex, grid, absolute, block) it is centred on its own box, like the icons. This comes from a
 * `vertical-align` length on the root, which only acts inside a line box. To align it differently,
 * pass an `align-*` class (e.g. `align-middle`): it replaces the default alignment.
 *
 * Custom size: set the `--rop-spinner-size` custom property on the spinner, e.g.
 * `style={{ '--rop-spinner-size': '40px' } as CSSProperties}` (or, in a project whose own Tailwind
 * build compiles it, an arbitrary-property class that sets the same variable: it replaces the
 * definition of `size` through the class merge). The box and the alignment length both read that
 * variable, so the spinner stays on the capitals in a line of text. It is the only supported way: a
 * `size-*` / `w-*` / `h-*` class resizes the box but not the alignment length, so in a line of text
 * the spinner would leave the capitals (outside text it stays centred on its box).
 *
 * Announced mode (default) renders a `role="status"` region that is mounted EMPTY; its text is
 * inserted on the next animation frame, so the announcement is an update of a region that already
 * exists in the DOM (a region created together with its text is often not read). The text is written
 * only when `label` changes, never on a plain re-render. Every announced spinner owns its own region:
 * for a section with many spinners prefer `decorative` on each plus a single status message.
 * `role`, `aria-hidden`, `aria-live` and `aria-atomic` are controlled by the component. The frame
 * callback does not fire in a background tab, so the announcement waits until the tab is visible.
 */
export const Spinner = /* @__PURE__ */ forwardRef<HTMLSpanElement, SpinnerProps>(function Spinner(
  { size = 'md', label = 'Loading', decorative = false, className, ...rest },
  ref,
) {
  const textRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (decorative) return;
    // Same rule as Icon: empty, whitespace-only or non-string (a JS consumer's `null`) is "no label".
    const text = typeof label === 'string' && label.trim() !== '' ? label : '';
    if (process.env.NODE_ENV !== 'production' && text === '') {
      console.error('[formrail] <Spinner> has an empty label: nothing is announced. Pass a label or use `decorative`.');
    }
    const frame = requestAnimationFrame(() => {
      // The text span is written imperatively and only here: React never owns its content, so a
      // re-render with the same label produces no DOM mutation at all.
      if (textRef.current) textRef.current.textContent = text;
    });
    // Unmounted (or label changed) before the frame: no update after unmount.
    return () => cancelAnimationFrame(frame);
  }, [label, decorative]);

  return (
    <span
      {...rest}
      ref={ref}
      // The semantics are ours and come AFTER the spread: a stray `aria-hidden` would hide the
      // status region (the announcement would silently die), a `role` / `aria-live` would break it.
      role={decorative ? undefined : 'status'}
      aria-hidden={decorative ? true : undefined}
      aria-live={undefined}
      aria-atomic={undefined}
      className={cn(BOX_CLASS, SIZE_CLASS[size], className)}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
        // `m-0!`: `Text` gives every descendant svg a -0.25em vertical margin (for its own icons), which
        // would pull this one out of its box.
        className="m-0! block size-full motion-safe:animate-rop-spinner"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
        <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {decorative ? null : <span ref={textRef} className="sr-only" />}
    </span>
  );
});
