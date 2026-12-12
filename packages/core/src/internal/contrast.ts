/**
 * @internal Not public API. Development-only colour maths for the contrast warning of `Button` (#1039): the relative
 * luminance and contrast ratio of WCAG 2.x, and the parse of the forms a browser gives back for a computed colour. Nothing
 * here is imported outside a `process.env.NODE_ENV !== 'production'` branch, so a production build carries none of it.
 */
export type Rgb = readonly [number, number, number];

// A plain string literal, not a `String.raw` tag: a bundler cannot prove a tagged template free of side effects, so a
// module-level one survives tree-shaking and ships in every import of the package, production included.
const NUMBER = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';
const channel = (text: string, scale: number): number => Math.min(255, Math.max(0, (Number.parseFloat(text) / scale) * 255));
const alphaOf = (text: string | undefined): number => {
  if (text === undefined) return 1;
  const value = text.endsWith('%') ? Number.parseFloat(text) / 100 : Number.parseFloat(text);
  return Number.isNaN(value) ? Number.NaN : value;
};

/**
 * The colour of a computed value as `[r, g, b]` in 0-255, or `null` when it cannot be read as one opaque colour: an empty
 * string (jsdom, SSR), a keyword, a form not known here (`oklch()`, `lab()`...), or an alpha below 1 (the colour under it
 * is unknown). Known forms: `#rgb`, `#rrggbb`, `rgb()`/`rgba()` (comma or space syntax) and `color(srgb r g b)`, which is
 * what a browser computes `color-mix(in srgb, ...)` to.
 */
export function parseColour(value: string): Rgb | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map((d) => d + d).join('') : hex[1]!;
    return [0, 2, 4].map((i) => Number.parseInt(digits.slice(i, i + 2), 16)) as unknown as Rgb;
  }
  const rgb = new RegExp(
    String.raw`^rgba?\(\s*(${NUMBER})(%?)\s*[,\s]\s*(${NUMBER})(%?)\s*[,\s]\s*(${NUMBER})(%?)\s*(?:[,/]\s*(${NUMBER}%?)\s*)?\)$`,
  ).exec(text);
  if (rgb) {
    if (alphaOf(rgb[7]) !== 1) return null;
    return [channel(rgb[1]!, rgb[2] ? 100 : 255), channel(rgb[3]!, rgb[4] ? 100 : 255), channel(rgb[5]!, rgb[6] ? 100 : 255)];
  }
  const srgb = new RegExp(String.raw`^color\(\s*srgb\s+(${NUMBER})\s+(${NUMBER})\s+(${NUMBER})\s*(?:/\s*(${NUMBER}%?)\s*)?\)$`).exec(text);
  if (srgb) {
    if (alphaOf(srgb[4]) !== 1) return null;
    return [channel(srgb[1]!, 1), channel(srgb[2]!, 1), channel(srgb[3]!, 1)];
  }
  return null;
}

/** WCAG 2.x relative luminance of an sRGB colour (0-255 channels). */
export function luminance([r, g, b]: Rgb): number {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2.x contrast ratio of two colours, from 1 to 21, whichever is the lighter. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** `#rrggbb` of a colour, for a message. */
export function toHex(colour: Rgb): string {
  return `#${colour.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}

/** A computed colour whose alpha is 0: nothing is drawn, the colour under it shows. */
const FULLY_TRANSPARENT = /^(?:transparent|rgba\(.*,\s*0\)|(?:rgb|color)\(.*\/\s*0%?\))$/;

/**
 * The colour behind `element`: the background of its first ancestor, itself included, whose background is opaque; the
 * `--color-rop-surface` of the page when none is. `null` when it cannot be known: a background image or gradient is
 * met first, or a semi-transparent colour (it mixes with what is under it), or the surface token is not a colour read here.
 */
export function backgroundBehind(element: Element): Rgb | null {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.backgroundImage !== '' && style.backgroundImage !== 'none') return null;
    const value = style.backgroundColor.trim();
    if (value === '' || FULLY_TRANSPARENT.test(value)) continue;
    return parseColour(value);
  }
  const surface = getComputedStyle(element.ownerDocument.documentElement).getPropertyValue('--color-rop-surface').trim();
  return parseColour(surface === '' ? '#ffffff' : surface);
}
