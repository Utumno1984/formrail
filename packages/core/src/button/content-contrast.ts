import { useCallback, useEffect, useRef, type ForwardedRef } from 'react';
import { backgroundBehind, contrastRatio, parseColour, toHex } from '../internal/contrast';

/** What the check reads from the props of a `Button`. */
interface ContrastProps {
  variant?: string | undefined;
  size?: string | undefined;
  className?: string | undefined;
  pressed?: boolean | undefined;
  disabled?: boolean | undefined;
  'aria-disabled'?: boolean | 'true' | 'false' | undefined;
}

/** The least ratio of a non-text component on its background (WCAG 1.4.11): the line and the plate of a transparent button. */
const MIN_RATIO = 3;

/** The buttons whose focus line and pressed plate are in the colour of their content: `focusRing` in `Button.tsx`. */
function drawsContentLine({ variant = 'secondary', size = 'md' }: ContrastProps): boolean {
  if (variant === 'primary' || variant === 'danger' || size === 'inline') return false;
  return variant === 'ghost' || size.startsWith('icon-');
}

function nameOf(node: HTMLElement): string {
  const label = node.getAttribute('aria-label')?.trim();
  if (label) return label;
  const ids = node.getAttribute('aria-labelledby')?.split(/\s+/) ?? [];
  const named = ids.map((id) => node.ownerDocument.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim();
  return named || node.textContent?.trim() || '(no name)';
}

/**
 * Development only (#1039): a button of the transparent family draws its focus line, and its pressed plate, in the colour
 * of its content, which a consumer can set to anything; CSS cannot check the contrast of that colour, so this does, once
 * after mount and when `className`, `variant`, `size` or `pressed` change. One `console.warn` per button and pair of colours. A
 * disabled button is not checked (its grey is deliberate), nor one over an image or a gradient (the colour behind it
 * cannot be known), nor a colour this cannot read (no warning, never an exception).
 */
function useContentContrastDev(forwarded: ForwardedRef<HTMLElement>, props: ContrastProps, unavailable: boolean) {
  const node = useRef<HTMLElement | null>(null);
  const warned = useRef(new Set<string>());
  const ref = useCallback(
    (element: HTMLElement | null) => {
      node.current = element;
      if (typeof forwarded === 'function') forwarded(element);
      else if (forwarded) forwarded.current = element;
    },
    [forwarded],
  );
  const { variant, size, className, pressed } = props;
  const checked = drawsContentLine(props) && !unavailable && !props.disabled && String(props['aria-disabled']) !== 'true';
  useEffect(() => {
    const element = node.current;
    if (!checked || !element) return;
    const content = parseColour(getComputedStyle(element).color);
    // A toggle that is on is filled with its content colour: what counts is the colour around it.
    const behind = content ? backgroundBehind((pressed && element.parentElement) || element) : null;
    if (!content || !behind) return;
    const ratio = contrastRatio(content, behind);
    if (ratio >= MIN_RATIO) return;
    const pair = `${toHex(content)} on ${toHex(behind)}`;
    if (warned.current.has(pair)) return;
    warned.current.add(pair);
    console.warn(
      `[formrail] <Button> "${nameOf(element)}": its content colour ${toHex(content)} on the background ${toHex(behind)} is ` +
        `${ratio.toFixed(1)}:1, below ${MIN_RATIO}:1. A transparent or icon-only button draws its focus line and its pressed plate ` +
        'in that colour (WCAG 1.4.11): give it a darker colour, or a lighter background.',
    );
  }, [checked, className, variant, size, pressed]);
  return ref;
}

/** Production: the forwarded ref as it is. The check, its message and its colour maths are not part of the bundle. */
const passThrough = (forwarded: ForwardedRef<HTMLElement>) => forwarded;

/**
 * @internal The ref a `Button` puts on its element: the one it was given, plus, in development, the node the contrast
 * check reads. The two are told apart once, at module load, so a production build keeps only the pass-through.
 */
export const useContentContrast: (forwarded: ForwardedRef<HTMLElement>, props: ContrastProps, unavailable: boolean) => ForwardedRef<HTMLElement> | ((element: HTMLElement | null) => void) =
  process.env.NODE_ENV !== 'production' ? useContentContrastDev : passThrough;
