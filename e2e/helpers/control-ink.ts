import type { Locator, Page } from '@playwright/test';
import { colourOf, type ColourProperty } from './colour';
import { gotoStory } from './story';

/**
 * One ink and one stroke for a light bordered control (#932, design principle 8).
 *
 * `expectOneInkAndStroke(control)` reads, on a control drawn on a light background with a visible border: the colour and
 * width of every border side that is drawn (width above 0, colour not transparent), the computed `color` of the control,
 * of every element inside it that holds text of its own (its label) and of every `svg` inside it (its icons). It fails
 * when no side is drawn ("no visible border: remove it from the list"), when a side, the label or an icon has another
 * colour than the control, or when a side is not as wide as the stroke that goes with the weight of the label.
 *
 * Adding a control to the check takes two steps:
 * 1. a cell in the story `Internal/ControlInk` (`packages/core/src/internal/ControlInk.stories.tsx`), test id
 *    `ink-<case>-<background>`, and `ink-<case>-disabled-<background>` for its disabled twin; a control that lives in an
 *    overlay stays in its own story, opened by the `open` step of its entry;
 * 2. one entry in `CONTROL_INK_CASES` below.
 */

/** The states `e2e/control-ink.spec.ts` reads a case in. */
export type InkState = 'rest' | 'hover' | 'pressed' | 'focus';

export interface ControlInkCase {
  /** Named in a failure. */
  name: string;
  /** The story id. */
  story: string;
  /** A viewport of its own (the sheet presentation of the save bar error panel is the narrow one). */
  viewport?: { width: number; height: number };
  /** What opens the overlay the control lives in, after the story is shown. */
  open?: (page: Page) => Promise<void>;
  /** The control. */
  target: (page: Page) => Locator;
  /** Its disabled twin, if the story has one: drawn in `--color-rop-disabled-content`. */
  disabled?: (page: Page) => Locator;
  /** The states it is read in; by default all of them. */
  states?: readonly InkState[];
  /**
   * Icon-only: pressed, the control is a plate of its ink (background, border and box one colour, the icon in the surface
   * colour), a filled shape for that moment; the spec asserts the plate instead of the outline.
   */
  plate?: boolean;
  /** Inline: focused from the keyboard it takes the fill of a link, whose text colour the border follows. */
  focusFill?: boolean;
  /** Read-only: the background does not change on hover. */
  fixedBackground?: boolean;
}

/**
 * The border width that goes with the weight of a label: the stroke chosen for the light bordered controls (S1, a 1px
 * border with a 400 label). A weight with no entry fails the check: a new weight comes with its border width.
 */
export const STROKE_BY_WEIGHT: Readonly<Record<number, number>> = { 400: 1 };

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;

interface Read {
  name: string;
  colour: number[];
}

/** The colour as `rgb(r, g, b)`, for a message. */
const show = (c: readonly number[]) => `rgb(${c.slice(0, 3).join(', ')})`;
const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export interface OneInkOptions {
  /** What the control is called in a failure (a case name and a state). */
  label?: string;
  /** The colour the ink must be, if the caller knows it (a token read with `inkOf`). */
  ink?: readonly number[];
}

/**
 * Asserts one ink and one stroke on `control` (see the module comment). Every failure names the control, the part and
 * both values, so a red run says what to fix.
 */
export async function expectOneInkAndStroke(control: Locator, { label = 'control', ink }: OneInkOptions = {}): Promise<void> {
  const content = await colourOf(control, 'color');
  const problems: string[] = [];
  if (ink && !same(content, ink)) problems.push(`its content is ${show(content)}, not the ink ${show(ink)}`);

  const widths = await control.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].map(parseFloat);
  });
  const drawn: { side: string; width: number; colour: number[] }[] = [];
  for (const [i, side] of SIDES.entries()) {
    const width = widths[i]!;
    const property = `border${side}Color` as ColourProperty;
    const [r, g, b, a] = await colourOf(control, property, { alpha: true });
    if (width > 0 && a! > 0) drawn.push({ side: side.toLowerCase(), width, colour: [r!, g!, b!] });
  }
  if (drawn.length === 0) throw new Error(`expectOneInkAndStroke: ${label}: no visible border: remove it from the list`);

  const textHolders = control.locator('xpath=descendant-or-self::*[text()[normalize-space()]]');
  const weight = await (async () => {
    const first = (await textHolders.count()) > 0 ? textHolders.first() : control;
    return Number(await first.evaluate((el) => getComputedStyle(el).fontWeight));
  })();
  const stroke = STROKE_BY_WEIGHT[weight];
  if (stroke === undefined) problems.push(`its label weight ${weight} has no border width in STROKE_BY_WEIGHT`);

  for (const { side, width, colour } of drawn) {
    if (!same(colour, content)) problems.push(`its ${side} border is ${show(colour)}, its content ${show(content)}`);
    if (stroke !== undefined && width !== stroke) {
      problems.push(`its ${side} border is ${width}px wide, the stroke of a ${weight} label is ${stroke}px`);
    }
  }

  const parts: Read[] = [];
  for (const [i, holder] of (await textHolders.all()).entries()) {
    parts.push({ name: `label ${i + 1} ("${((await holder.evaluate((el) => el.textContent ?? '')).trim()).slice(0, 24)}")`, colour: await colourOf(holder, 'color') });
  }
  for (const [i, icon] of (await control.locator('svg').all()).entries()) {
    parts.push({ name: `icon ${i + 1}`, colour: await colourOf(icon, 'color') });
  }
  for (const part of parts) {
    if (!same(part.colour, content)) problems.push(`its ${part.name} is ${show(part.colour)}, the control ${show(content)}`);
  }

  if (problems.length > 0) throw new Error(`expectOneInkAndStroke: ${label}: ${problems.join('; ')}`);
}

/**
 * The colour a token resolves to where `control` is drawn: a probe inserted next to it, painted with the token's own
 * utility (`text-rop-control-ink`, `text-rop-disabled-content`), so a derived token is read with its formula, as the
 * library compiles it, and a wrapper that redefines its bases (a scoped theme) is followed; or a system colour.
 */
export async function inkOf(control: Locator, ink: `text-rop-${string}` | 'ButtonText' | 'GrayText' | 'Canvas'): Promise<number[]> {
  const probe = await control.evaluateHandle((el, ink) => {
    const span = document.createElement('span');
    span.setAttribute('data-ink-probe', '');
    if (ink.startsWith('text-')) span.className = ink;
    else span.style.color = ink;
    (el.parentElement ?? document.body).appendChild(span);
    return span;
  }, ink);
  try {
    return await colourOf(control.page().locator('[data-ink-probe]'), 'color');
  } finally {
    await probe.evaluate((el) => (el as Element).remove());
    await probe.dispose();
  }
}

const cell = (id: string) => (page: Page) => page.getByTestId(id);
const STORY = 'internal-controlink--matrix';
const ICON_ONLY = { plate: true } as const;

/** A secondary Button (or a control built on it) of `Internal/ControlInk`, read on `surface`. */
function inStory(name: string, id: string, { disabled = false, ...rest }: { disabled?: boolean } & Partial<Omit<ControlInkCase, 'disabled'>> = {}): ControlInkCase {
  return {
    name,
    story: STORY,
    target: cell(`ink-${id}-surface`),
    ...(disabled ? { disabled: cell(`ink-${id}-disabled-surface`) } : {}),
    ...rest,
  };
}

/** The ids of the cells of `Internal/ControlInk`, read on every background at rest. */
export const STORY_CELLS = [
  'sm',
  'md',
  'lg',
  'icon-xs',
  'icon-sm',
  'icon-md',
  'inline',
  'as-child',
  'menu-trigger',
  'file-upload',
  'file-upload-forced',
] as const;

/** Every light bordered control under the check. */
export const CONTROL_INK_CASES: readonly ControlInkCase[] = [
  inStory('Button secondary sm', 'sm'),
  inStory('Button secondary md', 'md', { disabled: true }),
  inStory('Button secondary lg', 'lg'),
  inStory('Button secondary inline', 'inline', { focusFill: true }),
  inStory('Button secondary icon-xs', 'icon-xs', ICON_ONLY),
  inStory('Button secondary icon-sm', 'icon-sm', ICON_ONLY),
  inStory('Button secondary icon-md', 'icon-md', { disabled: true, ...ICON_ONLY }),
  inStory('Button secondary asChild link', 'as-child', { disabled: true }),
  inStory('MenuTrigger asChild around a secondary Button', 'menu-trigger'),
  inStory('FileUpload "Choose files"', 'file-upload', { disabled: true }),
  // Read-only: dashed, and the background never changes, so pressing it is read like the rest.
  inStory('FileUpload "Choose files", forced (dashed)', 'file-upload-forced', { states: ['rest', 'hover', 'focus'], fixedBackground: true }),
  {
    name: 'DatePicker calendar button',
    story: STORY,
    target: (page) => page.getByTestId('ink-date-picker-surface').getByRole('button', { name: /^Choose date/ }),
    ...ICON_ONLY,
  },
  {
    name: 'ConfirmDialog cancel',
    story: 'overlays-confirmdialog--danger',
    target: (page) => page.getByRole('button', { name: 'Cancel', exact: true }),
  },
  {
    name: 'Toast action',
    story: 'overlays-toast--variants',
    target: (page) => page.getByRole('button', { name: 'Undo' }),
  },
  {
    name: 'Save bar error panel close (dialog)',
    story: 'floorplans-object-page-footer--long-error-panel',
    target: (page) => page.locator('[data-object-page-footer-panel-close]'),
  },
  {
    name: 'Save bar error panel close (sheet)',
    story: 'floorplans-object-page-footer--long-error-panel',
    viewport: { width: 375, height: 667 },
    target: (page) => page.locator('[data-object-page-footer-panel-close]'),
  },
  {
    name: '"+N" of tagsCell',
    story: 'data-cell-presets--tags-no-play',
    target: (page) => page.locator('#storybook-root tbody button').first(),
  },
  {
    name: 'Pro RebaseNotice per-field button',
    story: 'pro-rebasenotice--three-conflicts',
    target: (page) => page.locator('[data-rebase-action="theirs"]').first(),
  },
  {
    name: 'Pro RebaseNotice "Use all server values"',
    story: 'pro-rebasenotice--three-conflicts',
    target: (page) => page.locator('[data-rebase-action="all"]'),
  },
];

/** Opens the story of a case and its overlay, and waits for the control. */
export async function showCase(page: Page, c: ControlInkCase): Promise<Locator> {
  if (c.viewport) await page.setViewportSize(c.viewport);
  await gotoStory(page, c.story);
  await c.open?.(page);
  const control = c.target(page);
  await control.waitFor({ state: 'visible' });
  return control;
}
