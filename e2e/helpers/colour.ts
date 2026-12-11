import type { Locator, Page } from '@playwright/test';

/** A colour property of `CSSStyleDeclaration` read by `colourOf` on an element. */
export type ColourProperty = 'backgroundColor' | 'color' | `border${'Top' | 'Right' | 'Bottom' | 'Left'}Color` | 'outlineColor';

export interface ColourOptions {
  /** Also return the alpha channel (`[r, g, b, a]`); default `[r, g, b]`. */
  alpha?: boolean;
  /** Read the property on this pseudo-element of the element. */
  pseudo?: '::after';
}

/**
 * A colour as 8-bit channels, resolved by the browser through a canvas, whatever serialization it
 * uses (`rgb()`, `color(srgb ...)`, `color-mix(...)`).
 *
 * - `colourOf(locator, property)`: the computed `property` of the element.
 * - `colourOf(page, '--token')`: the computed custom property on `:root`.
 *
 * Throws when the value is empty or not a colour (e.g. an unset custom property), where the canvas
 * would otherwise keep its default fill and report black.
 */
export function colourOf(target: Locator, property: ColourProperty, options?: ColourOptions): Promise<number[]>;
export function colourOf(target: Page, token: `--${string}`, options?: ColourOptions): Promise<number[]>;
export function colourOf(target: Locator | Page, what: string, { alpha = false, pseudo }: ColourOptions = {}): Promise<number[]> {
  const element = 'goto' in target ? target.locator(':root') : target;
  return element.evaluate(
    (el, { what, alpha, pseudo }) => {
      const style = getComputedStyle(el, pseudo);
      const value = what.startsWith('--') ? style.getPropertyValue(what).trim() : (style[what as 'color'] as string);
      if (!CSS.supports('color', value)) throw new Error(`colourOf: ${what} is ${JSON.stringify(value)}, not a colour`);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, alpha ? 4 : 3));
    },
    { what, alpha, pseudo },
  );
}

/** What is painted at some points of the viewport (CSS px): the colour of their pixels in a screenshot. */
export async function pixelsAt(page: Page, points: readonly (readonly [x: number, y: number])[]): Promise<number[][]> {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(async ({ png, points }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return points.map(([x, y]) => Array.from(ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data.slice(0, 3)));
  }, { png, points });
}

/** WCAG 2 relative luminance of an 8-bit sRGB colour (`[r, g, b]`, alpha ignored): 0 is black, 1 is white. */
export function relativeLuminance(rgb: ArrayLike<number>): number {
  const linear = (c: number): number => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgb[0]!) + 0.7152 * linear(rgb[1]!) + 0.0722 * linear(rgb[2]!);
}

/** WCAG 2 contrast ratio of two 8-bit sRGB colours, from 1 (same luminance) to 21 (black on white). */
export function contrastRatio(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
