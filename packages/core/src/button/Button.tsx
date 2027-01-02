import {
  cloneElement,
  forwardRef,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useRef,
  version,
  type ButtonHTMLAttributes,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type SVGProps,
} from 'react';
import { Slot, Slottable } from '@radix-ui/react-slot';
import { presentStatus, type AsyncActionStatus } from '../async-action/async-action-status';
import { Icon, iconClass, iconElement, type IconSize } from '../icon/Icon';
import { joinIds, presentReason, ReasonDescription } from '../internal/disabled-reason';
import { statusIcons } from '../internal/icons';
import { ReasonHint } from '../internal/reason-hint';
import { cn } from '../utils/cn';
import { useActionStatusWarnings } from './action-status-warnings';
import { useContentContrast } from './content-contrast';
import { OPTICAL_LABEL_TYPOGRAPHY, OpticalLabel } from '../utils/OpticalLabel';
import { useLabelDisplayWarning } from './label-display-warning';
import { useToggleWarnings } from './toggle-warnings';
import {
  FOCUS_FILL_LINK,
  FOCUS_RING_CONTENT,
  FOCUS_RING_DISABLED,
  FOCUS_RING_FILLED,
  FOCUS_RING_FILLED_XS,
  FOCUS_RING_INSET,
} from '../internal/focus-ring';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonTextSize = 'sm' | 'md' | 'lg' | 'inline';
export type ButtonIconSize = 'icon-xs' | 'icon-sm' | 'icon-md';
export type ButtonSize = ButtonTextSize | ButtonIconSize;

// Full literals (Tailwind scan, which also reads comments: do not write the bare names of the
// shadow-like utilities here). The keyboard focus indicator is an arbitrary declaration, not one of
// those utilities, because they make Tailwind v4 emit many global `--tw-*` defaults in its
// un-namespaced layer (see the README). `:focus-visible`: keyboard only, never on click. It is
// chosen per variant and size by `focusRing` below, not part of BASE.
// Width cap: the container's stretch size (see TEXT_CONTROL_BOX in internal/field-control-styles.ts, #909). Same
// as `100%` on a native `<button>`, which the UA makes border-box; it also holds an `asChild` link or span, which are
// content-box, so their padding and border no longer pass a narrow container.
// The state and variant utilities are component classes (#1112, part 6b), in styles/controls.css: `rop-btn` holds the
// fallbacks of the width cap, the disabled cursor and the disabled content. What a consumer `className` may override
// stays a plain utility here, so `cn` still drops the default it conflicts with.
const BASE =
  'inline-flex max-w-[var(--rop-fill-max-w,100%)] rop-btn shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 ' +
  'rounded-rop-md border border-transparent text-center no-underline font-rop-sans font-[500] [overflow-wrap:anywhere]';
// Disabled (#876): the neutral grey of the disabled tokens, by family, never an opacity (it would read as "available,
// but quieter" and fade the focus line). Filled (primary, danger): a grey fill and grey content; light (secondary): grey
// content, and so a grey border, which is `currentColor`; transparent (ghost): grey content. Native `disabled` (in
// `rop-btn` and the filled variants' classes), and `aria-disabled` (a reason, an `asChild` link) unless the button is
// pending (`aria-busy`, #844), which keeps its look. Forced colours: the system "disabled" colour, which an
// `aria-disabled` control does not get on its own, and on the border too: forced colours repaint the border in a system
// colour of their own, not in `currentColor`, so a secondary would keep a ButtonText border around its GrayText label
// (one ink, design principle 8).
const UNAVAILABLE_FILLED = 'rop-btn-unavailable-fill';
const UNAVAILABLE_CONTENT = 'rop-btn-unavailable';

// The ghost variant and the `icon-xs` size are also read on their own, by `ghostIconXsButtonClass`.
const GHOST = 'bg-transparent text-rop-primary-text rop-btn-ghost';
const GHOST_INLINE_PRESSED = 'rop-btn-ghost-inline-pressed';
// Pressed or open, a transparent or icon-only button is a filled plate: the background takes the colour the content has
// at rest (a danger icon, a consumer colour), so it must stay the element's `color`; what is drawn on it takes the
// surface colour through the fill of the text and the colour of the icons. The focus line, in the colour of the content,
// takes the surface colour too. Forced colours would remove the plate: it is the system text colour there, with the
// focus line still in `Highlight`. A component class (styles/controls.css).
const PLATE = 'rop-btn-plate';
// On (`pressed`), the same plate for as long as it lasts, `secondary` included. Its colour is the control ink, whatever the
// variant: a ghost in the primary colour would look like the primary action. A plain utility, so a consumer text colour
// replaces it, and is then the colour of the plate.
const TOGGLE = 'rop-btn-toggle';
const TOGGLE_ON = 'text-rop-control-ink';
const TOGGLE_FILLED = { primary: 'rop-btn-toggle-primary', danger: 'rop-btn-toggle-danger' };
const ICON_XS = 'size-6 p-0';
const ICON_XS_ICON: IconSize = 'sm';

/**
 * The keyboard focus indicator, inside the box with the geometry of its family (#1031, design principle 6): a white
 * line inside the fill of `primary` and `danger` (-3px on the 24px `icon-xs`), a line in the colour of the content on
 * transparent (`ghost`) and icon-only buttons, the focus-colour line on light ones. Unavailable with a reason, every
 * variant has the same neutral fill, on which a white line is invisible (#864): it takes the light line. `inline`
 * is a link to the eye, and takes the filled focus of links. On a `plate` (a toggle that is on) the line is inside the
 * fill, as on the filled ones: at the edge, in the surface colour, it would only make the plate look smaller.
 */
function focusRing(variant: ButtonVariant, size: ButtonSize, unavailable: boolean, plate: boolean): string {
  if (plate) return size === 'icon-xs' || size === 'inline' ? FOCUS_RING_FILLED_XS : FOCUS_RING_FILLED;
  // Disabled but focusable, the line is grey (FOCUS_RING_DISABLED, joined below); its geometry is the one chosen here.
  if (size === 'inline') return FOCUS_FILL_LINK;
  if (unavailable) return FOCUS_RING_INSET;
  if (variant === 'primary' || variant === 'danger') return size === 'icon-xs' ? FOCUS_RING_FILLED_XS : FOCUS_RING_FILLED;
  if (variant === 'ghost' || size.startsWith('icon-')) return FOCUS_RING_CONTENT;
  return FOCUS_RING_INSET;
}

/** What a transparent or icon-only button shows while pressed or open. The filled variants and `inline` (a link to the eye) have their own. */
function pressedLook(variant: ButtonVariant, size: ButtonSize): string {
  if (variant === 'primary' || variant === 'danger') return '';
  if (size === 'inline') return variant === 'ghost' ? GHOST_INLINE_PRESSED : '';
  return variant === 'ghost' || size.startsWith('icon-') ? PLATE : '';
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  // Hover/active only on an enabled control (the component class of the variant); primary/danger darken (keeps the
  // white text AA) and take the grey fill when disabled.
  primary: 'bg-rop-primary text-rop-primary-contrast rop-btn-primary',
  // One ink (#932, design principle 8): the border is the colour of the label and icons, in every state, and the 1px
  // border goes with a 400 label.
  secondary: 'border-current bg-rop-surface text-rop-control-ink font-[400] rop-btn-secondary',
  ghost: GHOST,
  danger: 'bg-rop-error text-rop-primary-contrast rop-btn-danger',
};

// Text sizes get their height from line height + vertical padding (+ 2px border), so they grow when
// the label wraps and a consumer `h-*` is a plain override; the icon-only ones are fixed squares.
// `inline` takes font and line height from the surrounding text and is exactly one line tall
// (`1lh`), so a button inside a paragraph never widens the line.
const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'px-2.5 py-[5px]', // 32px
  md: 'px-3.5 py-[7px]', // 36px
  lg: 'px-4 py-[11px]', // 44px
  // `justify-start` overrides BASE's `justify-center`: centered content whose width is clamped by
  // the width cap while `whitespace-nowrap` keeps it from wrapping would otherwise overflow
  // symmetrically on both sides, pushing roughly half the label off-screen to the left (invisible,
  // not just "overflowing" as documented below).
  // `underline`: inline sits inside running text, where `text-rop-primary-text` on `text-rop-text` only
  // measures ~2.8:1 (WCAG 1.4.1/technique G183 wants 3:1 to rely on color alone) — permanent, not
  // `rop-hover:`, since the indicator must be visible without interacting. SVG icons ignore
  // text-decoration, so a leading/trailing icon is unaffected.
  inline:
    'h-[1lh] whitespace-nowrap justify-start px-1 align-baseline text-[length:inherit] leading-[inherit] underline underline-offset-2',
  'icon-xs': ICON_XS,
  'icon-sm': 'size-8 p-0',
  'icon-md': 'size-9 p-0',
};

// Label typography. A plain-text label (wrapped in `OpticalLabel`) uses `line-height: 1`; the 20px line
// box the sizes above are tuned for is restored by the wrapper's `min-h-5`, so heights do not change.
// Anything else (asChild, element children, mixed content) keeps the `text-rop-label` size + line height.
const TEXT_SIZES = new Set<ButtonSize>(['sm', 'md', 'lg']);
const LABEL_PLAIN = 'text-rop-label';
const LABEL_WRAPPED = OPTICAL_LABEL_TYPOGRAPHY;

const isPlainText = (node: ReactNode): boolean =>
  typeof node === 'string' ||
  typeof node === 'number' ||
  (Array.isArray(node) && node.length > 0 && node.every((n) => typeof n === 'string' || typeof n === 'number'));

const ICON_SIZE: Record<ButtonSize, IconSize> = {
  inline: 'xs',
  sm: 'sm',
  md: 'sm',
  lg: 'md',
  'icon-xs': ICON_XS_ICON,
  'icon-sm': 'md',
  'icon-md': 'lg',
};

// `labelDisplay="auto"`: the compact form is a component class (`rop-btn-auto`, styles/controls.css), which the script reads
// too. Here what depends on the size: the padding and border that make the height with one line of text, and the
// icon, one or two steps up its scale through its own token, so a status or a `pressedIcon` follows it.
const LABEL_AUTO: Partial<Record<ButtonSize, string>> = {
  sm: 'rop-btn-auto [--rop-btn-pad:12px] rop-compact:[--icon-rop-sm:var(--icon-rop-md)]',
  md: 'rop-btn-auto [--rop-btn-pad:16px] rop-compact:[--icon-rop-sm:var(--icon-rop-lg)]',
  lg: 'rop-btn-auto [--rop-btn-pad:24px] rop-compact:[--icon-rop-md:var(--icon-rop-lg)]',
};

type IconElement = ReactElement<SVGProps<SVGSVGElement>>;

/**
 * @internal Not public API. The classes of a ghost `icon-xs` `Button` (the default close button of the panels),
 * before its consumer's `className`: for a control of the system that must look exactly like that `Button` without
 * shipping the component (the own close button of a Sheet, #721). Read from the same constants as `Button`, and only
 * those, so a bundle that needs just this button does not carry every variant and size.
 */
export function ghostIconXsButtonClass(): string {
  return `${BASE} ${GHOST} ${ICON_XS} ${FOCUS_RING_CONTENT} ${PLATE} ${UNAVAILABLE_CONTENT} ${FOCUS_RING_DISABLED}`;
}

/** @internal Not public API. The icon size of a `Button` of size `icon-xs` (see `ghostIconXsButtonClass`). */
export const ICON_XS_BUTTON_ICON_SIZE: IconSize = ICON_XS_ICON;

// `aria-label` / `aria-labelledby` are left out here and declared by every size branch below, with
// the same TSDoc: an HTML declaration would add its generic text to theirs in the props table.
interface ButtonBaseProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'aria-labelledby'> {
  /**
   * Visual emphasis. A `ghost` button with a light text colour of its own (on a dark bar) needs a dark
   * `--color-rop-surface` there too: pressed or open, it is a plate in its text colour with the label in the surface colour.
   * A `ghost` or icon-only button draws its focus line and that plate in the colour of its content, so in development a
   * content colour below 3:1 (WCAG 1.4.11) on the colour behind the button logs one `console.warn` naming the button, both
   * colours and the ratio; silence it by fixing the colour. A disabled button, one over an image or a gradient, and a
   * production build are not checked.
   * @default 'secondary'
   */
  variant?: ButtonVariant;
  /**
   * Renders the single child element (e.g. an `<a href>`) instead of a `<button>`, merging classes,
   * props, `onClick` and `ref` into it (the child's own `className` wins over the Button's). `type`
   * is not defaulted in this mode (an explicit one is passed on); `disabled` becomes
   * `aria-disabled="true"` + `tabIndex=-1` + a blocked click, since only `<button>` has a native one.
   * The `href` of a disabled link stays, so middle-click / "open in new tab" still navigate.
   * @default false
   */
  asChild?: boolean;
  /** An `<svg>` shown before the label, sized by `size`. Decorative: never part of the name. */
  leadingIcon?: IconElement;
  /** An `<svg>` shown after the label, sized by `size`. Decorative: never part of the name. */
  trailingIcon?: IconElement;
  /** The label. Plain text, or any content with `asChild`. Omit it for the icon-only sizes. */
  children?: ReactNode;
  /**
   * Why the action is unavailable right now (e.g. "Select at least one record"). Given, the button is disabled but
   * stays focusable, so a keyboard or screen reader user can reach it and hear why:
   * - `aria-disabled="true"`, never the `disabled` attribute, and it keeps its place in the Tab order;
   * - a click, Enter or Space does nothing (`onClick` is not called, a `type="submit"` submits nothing, an
   *   `asChild` link does not navigate). Nor do the other handlers that start an action, whoever passes them (you,
   *   or a trigger the button is the `asChild` child of, e.g. a `MenuTrigger`): `onPointerDown` and `onMouseDown`
   *   are not called, nor `onKeyDown` / `onKeyUp` for Enter and Space, and for ArrowDown and ArrowUp when the
   *   button opens a popup (`aria-haspopup`, or `role="combobox"`). So it opens no menu or list. Every other key
   *   still reaches them (Tab, and the arrow keys of a roving group);
   * - the reason is its accessible description (`aria-describedby`, added to yours); the accessible name does not
   *   change;
   * - the reason is shown in a hint (a small tooltip) on hover, on keyboard focus and on a tap (never at mount),
   *   and Escape hides it; the tap that opens it runs nothing. Do not also wrap the button in a `Tooltip`.
   *
   * Plain text only: a hint cannot hold a link or any other interactive content.
   * `false`, `null`, `undefined` and a blank string count as no reason, so `!selected && reason` can be passed as is.
   * With no reason the button works as without the prop. A reason that counts wins over `disabled` (the button stays
   * focusable), and passing both logs a development warning. Read at
   * every render: a reason that changes updates the description and an open hint, and a button that becomes
   * unavailable while it has the focus keeps it (the change is not announced: the reason is read on the next focus).
   * For that, keep the prop passed while the reason comes and goes (`disabledReason={busy ? 'Saving…' : undefined}`):
   * adding or removing the prop itself remounts the button.
   */
  disabledReason?: string | false | null | undefined;
  /**
   * The status of the asynchronous action this button runs. Controlled: you set it. A spinner (`pending`), a circled check
   * (`success`), a circled cross (`error`) or a warning triangle (`partial`) takes the place of `leadingIcon` (of the whole
   * content in the icon-only sizes), at the same size, so the width never changes; `idle` shows the icon. With a status, the
   * icon keeps only its look from its inline `style` (colour, opacity, fill, stroke, filter, transforms, animations, CSS
   * variables except `--icon-rop-*`) and its plain size, margin, padding, border, min, max and flex classes are cleared. Classes with a variant
   * (`sm:`, `md:`), positioning classes (`absolute`, `fixed`) and `!important` still apply and can change the width. An icon
   * hidden by the `hidden` class or `display: none` shows.
   * - `pending`: `aria-busy` and `aria-disabled`, never `disabled`, so the focus stays, in the colours of the button. A
   *   click, a tap, Enter and Space do nothing, a `submit` or `reset` button included, and the `onClick` of its ancestors is
   *   not called; nor does a menu or dialog trigger around it act. Enter and Space (the arrows too on a popup trigger) pressed
   *   while pending do not bubble to its containers, nor does their release, also after the outcome; a key pressed before
   *   bubbles both (your `onKeyUp` does not run while pending). Of a key already down when the focus arrives, only the release
   *   bubbles. Your `onPointerDown` and `onMouseDown` are not called either, `onClickCapture` is; a press
   *   started while pending and released after the outcome runs the action. A form sent another way (another submit button,
   *   `requestSubmit()`) is not blocked: guard it in `onSubmit`, which also sees each repeat of an Enter held down in a field.
   * - The block starts with the render that has `pending`: set it at once in `onClick`. If you delay it, ignore further
   *   activations yourself from the first one.
   * - An outcome: the button works, and a click runs the action again. The name never changes and nothing is announced:
   *   announce the outcome yourself (a toast, or a `role="status"` region).
   * - With any status, Enter held down activates once, and the repeated keydowns of a held key do not bubble.
   * - `disabled` and `disabledReason` win over `pending` (no spinner, no `aria-busy`); an outcome still shows, in grey. Do not
   *   pass `disabled` while pending, nor use a `<fieldset disabled>`: the focus would be lost.
   *
   * The status is yours: set it back to `'idle'` when a dialog or a form that held it opens again.
   *
   * Pass `'idle'`, not `undefined`, between runs, and a `leadingIcon`: without one an empty space is kept for the status, and
   * a development warning says so. Ignored with `asChild`. Your own `aria-busy` is not used while a status is given.
   */
  actionStatus?: AsyncActionStatus | undefined;
  /**
   * Makes the button a toggle, and says whether it is on. Controlled: change it in `onClick`. It renders `aria-pressed`, and
   * an on button is a filled plate, the same for `secondary`, `ghost` and the icon-only sizes; its box never changes.
   * `undefined` is not a toggle: no `aria-pressed`. An `aria-pressed` of your own has no look, and `pressed` wins over it.
   *
   * Keep the same label in both states ("Mute", never "Mute" then "Unmute"): a screen reader already says the state. A label
   * that changes together with `pressed` logs a development warning.
   * - `secondary` and `ghost` only: a `primary` or `danger` button is the action of its block (a development warning).
   * - The plate has the colour of the text, so a text colour in `className` becomes the colour of the plate.
   * - The label is plain text: a badge inside it does not take the colours of the plate.
   * - Disabled, or unavailable with a reason, it is grey and keeps `aria-pressed` and its icon; pending, it keeps the plate.
   * - Disabled, unavailable or printed it has no plate, so without a `pressedIcon` it looks as it does when off: give it one.
   * - In a list, give the button of each record its own `key`: reused for another record, its label and its state change together.
   * - Ignored with `asChild` (a link has no pressed state), and not for an action of an `ActionBar`, whose menu has no toggles.
   */
  pressed?: boolean | undefined;
  /**
   * An `<svg>` that takes the place of `leadingIcon` (of the content, in the icon-only sizes) while `pressed` is true, at the
   * same size. Decorative. It is what still shows the state where there is no plate: disabled, unavailable, printed. Without an
   * icon to replace, the width would change, and a development warning says so. Both icons follow the size rules of
   * `actionStatus`, whose status is drawn instead of either.
   */
  pressedIcon?: IconElement | undefined;
}

interface LabelDisplay {
  /**
   * `auto`: where every pointer is precise and can hover (a mouse or a trackpad, no touch screen), the button is a square as high as
   * it is with its text, with a larger `leadingIcon` and the label in a hint, on hover and on keyboard focus. Everywhere else
   * (a phone, a tablet, a laptop that also has a touch screen) and in print it shows icon and text, and no hint. CSS decides
   * before the first paint, by the input and never by the width of the window. The accessible name is the same in both.
   * - Sizes `sm`, `md` and `lg` only (not `inline`, not the icon-only sizes), with a `leadingIcon` and a label in plain
   *   text. Without them, or with `asChild`, the text stays in view and a development warning says so. A label rendered by a
   *   component (a translation component) is not plain text: pass the translated string.
   * - Only the shape changes: colours, pressed look and focus line stay. A `trailingIcon` shows with the text only.
   * - Width, minimum width, padding and flex classes in `className` do not deform the square while they are in the same CSS
   *   layer as the library; a height class (`h-12`) makes it larger. Inline styles and `!important` win.
   * - The hint closes when the button is pressed. With `disabledReason` it says both ("Delete: Already archived"). Disabled with
   *   no reason there is no hint, so nothing on screen names the button: prefer `disabledReason`.
   * - Do not also wrap the button in a `Tooltip`. `ActionBar` and `ObjectPageActions` do not take it.
   * - To change it later, keep the prop passed (`'visible'` and `'auto'`): adding or removing the prop itself remounts the button.
   * @default 'visible'
   */
  labelDisplay?: 'visible' | 'auto' | undefined;
  /**
   * Height scale (`sm` 32px, `md` 36px, `lg` 44px) or `inline` (one text line, for use inside a
   * paragraph): the text sizes. The square icon-only sizes (`icon-xs` 24px, `icon-sm`
   * 32px, `icon-md` 36px) are never implied: pass one explicitly, together with `aria-label` or
   * `aria-labelledby` (there is no visible text).
   * @default 'md'
   */
  size?: Exclude<ButtonTextSize, 'inline'>;
  /** Accessible name. Required with the `icon-*` sizes (this or `aria-labelledby`): they have no visible text. */
  'aria-label'?: string | undefined;
  /** Id of the element that names the button. Required with the `icon-*` sizes (this or `aria-label`). */
  'aria-labelledby'?: string | undefined;
}

type AccessibleName =
  | {
      /** Accessible name. Required with the `icon-*` sizes (this or `aria-labelledby`): they have no visible text. */
      'aria-label': string;
      /** Id of the element that names the button. Required with the `icon-*` sizes (this or `aria-label`). */
      'aria-labelledby'?: string;
    }
  | {
      /** Id of the element that names the button. Required with the `icon-*` sizes (this or `aria-label`). */
      'aria-labelledby': string;
      /** Accessible name. Required with the `icon-*` sizes (this or `aria-labelledby`): they have no visible text. */
      'aria-label'?: string;
    };

/**
 * Text sizes need nothing extra. The `icon-*` sizes have no visible text, so TypeScript requires an
 * accessible name (`aria-label` or `aria-labelledby`); a missing/blank one is also reported with
 * `console.error` in development.
 */
export type ButtonProps = ButtonBaseProps &
  (
    | {
        /**
         * Height scale (`sm` 32px, `md` 36px, `lg` 44px) or `inline` (one text line, for use inside a
         * paragraph): the text sizes. The square icon-only sizes (`icon-xs` 24px, `icon-sm`
         * 32px, `icon-md` 36px) are never implied: pass one explicitly, together with `aria-label` or
         * `aria-labelledby` (there is no visible text).
         * @default 'md'
         */
        size?: ButtonTextSize;
        /** Accessible name. Required with the `icon-*` sizes (this or `aria-labelledby`): they have no visible text. */
        'aria-label'?: string | undefined;
        /** Id of the element that names the button. Required with the `icon-*` sizes (this or `aria-label`). */
        'aria-labelledby'?: string | undefined;
        /**
         * `auto`: where every pointer is precise and can hover (a mouse or a trackpad, no touch screen), the button is a square as high as
         * it is with its text, with a larger `leadingIcon` and the label in a hint, on hover and on keyboard focus. Everywhere else
         * (a phone, a tablet, a laptop that also has a touch screen) and in print it shows icon and text, and no hint. CSS decides
         * before the first paint, by the input and never by the width of the window. The accessible name is the same in both.
         * - Sizes `sm`, `md` and `lg` only (not `inline`, not the icon-only sizes), with a `leadingIcon` and a label in plain
         *   text. Without them, or with `asChild`, the text stays in view and a development warning says so. A label rendered by a
         *   component (a translation component) is not plain text: pass the translated string.
         * - Only the shape changes: colours, pressed look and focus line stay. A `trailingIcon` shows with the text only.
         * - Width, minimum width, padding and flex classes in `className` do not deform the square while they are in the same CSS
         *   layer as the library; a height class (`h-12`) makes it larger. Inline styles and `!important` win.
         * - The hint closes when the button is pressed. With `disabledReason` it says both ("Delete: Already archived"). Disabled with
         *   no reason there is no hint, so nothing on screen names the button: prefer `disabledReason`.
         * - Do not also wrap the button in a `Tooltip`. `ActionBar` and `ObjectPageActions` do not take it.
         * - To change it later, keep the prop passed (`'visible'` and `'auto'`): adding or removing the prop itself remounts the button.
         */
        labelDisplay?: undefined;
      }
    | LabelDisplay
    | ({
        /**
         * Height scale (`sm` 32px, `md` 36px, `lg` 44px) or `inline` (one text line, for use inside a
         * paragraph): the text sizes. The square icon-only sizes (`icon-xs` 24px, `icon-sm`
         * 32px, `icon-md` 36px) are never implied: pass one explicitly, together with `aria-label` or
         * `aria-labelledby` (there is no visible text).
         */
        size: ButtonIconSize;
        /**
         * `auto`: where every pointer is precise and can hover (a mouse or a trackpad, no touch screen), the button is a square as high as
         * it is with its text, with a larger `leadingIcon` and the label in a hint, on hover and on keyboard focus. Everywhere else
         * (a phone, a tablet, a laptop that also has a touch screen) and in print it shows icon and text, and no hint. CSS decides
         * before the first paint, by the input and never by the width of the window. The accessible name is the same in both.
         * - Sizes `sm`, `md` and `lg` only (not `inline`, not the icon-only sizes), with a `leadingIcon` and a label in plain
         *   text. Without them, or with `asChild`, the text stays in view and a development warning says so. A label rendered by a
         *   component (a translation component) is not plain text: pass the translated string.
         * - Only the shape changes: colours, pressed look and focus line stay. A `trailingIcon` shows with the text only.
         * - Width, minimum width, padding and flex classes in `className` do not deform the square while they are in the same CSS
         *   layer as the library; a height class (`h-12`) makes it larger. Inline styles and `!important` win.
         * - The hint closes when the button is pressed. With `disabledReason` it says both ("Delete: Already archived"). Disabled with
         *   no reason there is no hint, so nothing on screen names the button: prefer `disabledReason`.
         * - Do not also wrap the button in a `Tooltip`. `ActionBar` and `ObjectPageActions` do not take it.
         * - To change it later, keep the prop passed (`'visible'` and `'auto'`): adding or removing the prop itself remounts the button.
         */
        labelDisplay?: undefined;
      } & AccessibleName)
  );

const isBlank = (value: unknown): boolean => typeof value !== 'string' || value.trim() === '';

const blockClick = (event: MouseEvent) => event.preventDefault();
// Pending: as with a native disabled button, whatever contains the button does not get the click either.
const swallowClick = (event: MouseEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

type KeyHandler = ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
type ActionHandlers = {
  onPointerDown?: unknown;
  onMouseDown?: unknown;
  onKeyDown?: KeyHandler;
  onKeyUp?: KeyHandler;
};

/** A key that starts the control's action: Enter and Space, plus ArrowDown and ArrowUp on a control that opens a popup. */
function startsAction(event: KeyboardEvent<HTMLElement>): boolean {
  if (event.key === 'Enter' || event.key === ' ') return true;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false;
  const popup = event.currentTarget.getAttribute('aria-haspopup');
  return (popup !== null && popup !== 'false') || event.currentTarget.getAttribute('role') === 'combobox';
}

const skipActionKeys = (handler: KeyHandler): KeyHandler =>
  handler &&
  ((event) => {
    if (!startsAction(event)) handler(event);
  });

/**
 * Unavailable with a reason, or pending: the handlers that would start an action are held back, whoever passed them (a Radix
 * `asChild` trigger opens its menu on a pointer down or on Enter, Space and the arrow keys, not on the click).
 */
function withoutActionHandlers(props: ActionHandlers): ActionHandlers {
  return {
    ...props,
    onPointerDown: undefined,
    onMouseDown: undefined,
    onKeyDown: skipActionKeys(props.onKeyDown),
    onKeyUp: skipActionKeys(props.onKeyUp),
  };
}

/**
 * The key handlers of a button with an `actionStatus`, around those in `props`.
 * - A key held down starts nothing again, so an action that ends meanwhile is not run in a loop.
 * - A key held back does not bubble, so a shortcut of a container does not act on it. Its release follows its first
 *   keydown, kept in `held`: a container never sees a key released that it did not see pressed, or the reverse.
 */
function statusKeyHandlers(
  props: ActionHandlers & { onBlur?: ((event: FocusEvent<HTMLElement>) => void) | undefined },
  held: Set<string>,
  pending: boolean,
) {
  return {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (startsAction(event)) {
        if (event.repeat) {
          event.stopPropagation();
          // The click of a repeated Enter. Space clicks on release, once.
          if (event.key === 'Enter') event.preventDefault();
          return;
        }
        if (pending) {
          event.stopPropagation();
          held.add(event.key);
        } else held.delete(event.key);
      }
      props.onKeyDown?.(event);
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      if (held.delete(event.key)) event.stopPropagation();
      else props.onKeyUp?.(event);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      held.clear();
      props.onBlur?.(event);
    },
  };
}

// The inline styles of an icon that are only its look, so they cannot change the box of the slot: the icon size tokens can.
const ICON_LOOK = /^(--(?!icon-rop-)|color|opacity|fill|stroke|transform|translate|rotate|scale|animation|transition|filter)/;

/**
 * The one owner of the leading slot of a button with an `actionStatus` or a `pressedIcon`: the shape of the state, else the icon, else an empty
 * `<svg>`. At the size of the button (see `actionStatus` for what of the icon's own box still applies), and never the target of the pointer: a
 * press on a shape that changes before the release is still a click on the button. `extra`: other props of the drawn `<svg>`.
 * @internal Exported for the menu items of an `ActionBar`, which show the same status.
 */
export function slotIcon(shape: IconElement | undefined, icon: ReactNode, size: IconSize, { className = '', ...extra }: SVGProps<SVGSVGElement> = {}): ReactElement {
  const own = shape ?? iconElement(icon) ?? <svg />;
  const { style } = own.props;
  const look = style && Object.fromEntries(Object.entries(style).filter(([key]) => ICON_LOOK.test(key)));
  return (
    <Icon {...(extra as object)} size={size} className={`${iconClass(size)} pointer-events-none m-0 p-0 border-0 min-w-0 min-h-0 max-w-none max-h-none flex-none ${className}`} style={look}>
      {own}
    </Icon>
  );
}

/** Unavailable with a reason: the button stays focusable and explains itself (see `disabledReason`). */
function useUnavailable(disabledReason: unknown, disabled: boolean | undefined) {
  const reason = presentReason(disabledReason);
  const conflict = reason !== undefined && !!disabled;
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && conflict) {
      console.warn(
        '[formrail] <Button>: both `disabled` and `disabledReason` are set. `disabledReason` wins: the button stays focusable ' +
          '(aria-disabled) and explains why it is unavailable. Pass `disabledReason` alone.',
      );
    }
  }, [conflict]);
  return reason;
}

/**
 * Button primitive. Renders `<button type="button">` (never an implicit `submit`), or, with
 * `asChild`, the child element carrying the same classes. The consumer `className` is merged last
 * and wins over the defaults. `ref` points to the rendered node (the child's node with `asChild`).
 *
 * `size="inline"` never wraps its label (`whitespace-nowrap`, so it stays one line tall inside a
 * paragraph). Accepted trade-off: in a container narrower than the label the button stays capped
 * at the container width and the text overflows it horizontally instead of wrapping; keep inline
 * labels short or clip/scroll the container.
 */
export const Button = /* @__PURE__ */ forwardRef<HTMLElement, ButtonProps>(function Button(props, forwardedRef) {
  const {
    variant = 'secondary',
    size = 'md',
    asChild = false,
    leadingIcon,
    trailingIcon,
    className,
    disabled,
    disabledReason,
    actionStatus,
    pressed,
    pressedIcon,
    labelDisplay = 'visible',
    type,
    onClick,
    children,
    ...own
  } = props;
  const reason = useUnavailable(disabledReason, disabled);
  const unavailable = reason !== undefined;
  const ref = useContentContrast(forwardedRef, props, unavailable);
  // With an `actionStatus`: the keys down on the button whose first keydown was held back.
  const heldKeys = useRef(new Set<string>());
  const given = presentStatus(actionStatus);
  const status = asChild ? undefined : given;
  // Two separate conditions: pending holds the activation back, and does not look unavailable.
  const pending = status === 'pending' && !disabled && !unavailable;
  const rest = unavailable || pending ? (withoutActionHandlers(own as ActionHandlers) as typeof own) : own;
  // Wrapped in the hint whenever one of its two props is passed, whatever its value: a reason or a form that changes while
  // the button has the focus must not remount it. Never wrapped without them (nothing changes for that button).
  const explained = 'disabledReason' in props || 'labelDisplay' in props;
  const describedBy = (reasonId: string | undefined) =>
    unavailable ? joinIds(reasonId, rest['aria-describedby']) : rest['aria-describedby'];
  const description = (reasonId: string | undefined) =>
    unavailable && reasonId ? <ReasonDescription id={reasonId}>{reason}</ReasonDescription> : null;

  const iconOnly = size.startsWith('icon-');
  const named = !isBlank(rest['aria-label']) || !isBlank(rest['aria-labelledby']);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && iconOnly && !named) {
      console.error(
        `[formrail] <Button size="${size}"> has no visible text: it needs an accessible name (aria-label or aria-labelledby).`,
      );
    }
  }, [iconOnly, named, size]);

  useActionStatusWarnings(props, given, unavailable);
  const toggle = !asChild && typeof pressed === 'boolean';
  const on = toggle && pressed;
  useToggleWarnings(props, toggle, on);

  // Filled while focused: a table cell that holds only this control draws no line around it (FOCUS_RING_CELL_LINK).
  const filledFocus = size === 'inline' ? { 'data-rop-focus-fill': '' } : undefined;
  const iconSize = ICON_SIZE[size];
  const wrapLabel = !asChild && TEXT_SIZES.has(size) && isPlainText(children);
  const labelClass = size === 'inline' || iconOnly ? '' : wrapLabel ? LABEL_WRAPPED : LABEL_PLAIN;
  // A pending button (#844) is `aria-disabled` too, but keeps its look; without `actionStatus`, a raw `aria-busy` says it.
  const busy = status ? pending : rest['aria-busy'] === true || rest['aria-busy'] === 'true';
  const filled = variant === 'primary' || variant === 'danger';
  const labelText = wrapLabel ? [children].flat().join('') : '';
  const adaptive = labelDisplay === 'auto' && iconElement(leadingIcon) && labelText.trim() ? LABEL_AUTO[size] : undefined;
  useLabelDisplayWarning(labelDisplay === 'auto' && !adaptive, children, own['aria-label']);
  const label = adaptive && (unavailable || !disabled) ? labelText : undefined;
  const classes = cn(
    BASE,
    VARIANT_CLASS[variant],
    SIZE_CLASS[size],
    labelClass,
    on && !filled && TOGGLE_ON,
    focusRing(variant, size, unavailable, on && !filled && !unavailable),
    !on && pressedLook(variant, size),
    toggle && (filled ? TOGGLE_FILLED[variant] : TOGGLE),
    !busy && filled && UNAVAILABLE_FILLED,
    !busy && UNAVAILABLE_CONTENT,
    !busy && FOCUS_RING_DISABLED,
    adaptive,
    className,
  );
  // `disabled` and a reason win over `pending`: the icon. An outcome is drawn whatever the button is.
  const statusShape = status && status !== 'idle' && (status !== 'pending' || pending) ? statusIcons[status] : undefined;
  // What is drawn in place of the icon: the status, else the icon of a toggle that is on.
  const shape = statusShape ?? ((on && iconElement(pressedIcon)) || undefined);
  const slotted = status || (toggle && pressedIcon);
  const drawIcon = (icon: IconElement) => (slotted ? slotIcon(shape, icon, iconSize) : <Icon size={iconSize}>{icon}</Icon>);
  // Icon-only: the shape replaces the children too, so at rest there is a slot only for an icon that is there.
  const leading = leadingIcon || shape || (status && !iconOnly) ? drawIcon(leadingIcon as IconElement) : null;
  const trailing = trailingIcon ? <Icon size={iconSize}>{trailingIcon}</Icon> : null;

  if (asChild) {
    if (!isValidElement(children) || children.type === Fragment) {
      throw new Error(`${process.env.NODE_ENV !== 'production' ? '[formrail] ' : ''}<Button asChild> expects exactly one React element as its child.`);
    }
    if (
      process.env.NODE_ENV !== 'production' &&
      Number.parseInt(version, 10) < 19 &&
      typeof children.type === 'function' &&
      !(children.type.prototype as { isReactComponent?: unknown } | undefined)?.isReactComponent
    ) {
      console.error(
        '[formrail] <Button asChild>: the child is a function component, which cannot receive the ref on React 18. Wrap it in forwardRef.',
      );
    }
    // Applied to the child itself, not through Slot: Slot only concatenates `className` (no merge
    // of conflicting utilities) and lets the child's props override ours. Here the child's own
    // classes go last through `cn`, and a disabled `<a>` (no native `disabled`) gets
    // `aria-disabled`, `tabIndex=-1` and a blocked click whatever the child declared. The `href`
    // is kept (link semantics), so middle-click / "open in new tab" are not prevented.
    // Unavailable with a reason: the same blocked click, but the link stays a tab stop.
    const child = cloneElement(children as ReactElement<{ className?: string }>, {
      className: cn(classes, (children.props as { className?: string }).className),
      ...(unavailable
        ? { onClick: blockClick, 'aria-disabled': true }
        : disabled
          ? { onClick: blockClick, 'aria-disabled': true, tabIndex: -1 }
          : {}),
    } as object);
    const renderLink = (reasonId?: string) => (
      <Slot
        {...rest}
        {...filledFocus}
        {...(type ? ({ type } as object) : {})}
        ref={ref}
        aria-describedby={describedBy(reasonId)}
        onClick={disabled || unavailable ? undefined : onClick}
      >
        {leading}
        <Slottable>{child}</Slottable>
        {trailing}
        {description(reasonId)}
      </Slot>
    );
    return explained ? <Explained reason={reason} label={label} render={renderLink} /> : renderLink();
  }

  // Icon-only: a lone <svg> child is put on the icon scale like leading/trailing icons.
  // With a status or a `pressedIcon`, an icon component is sized as well: an outcome that comes in its place has that size.
  const content = !iconOnly
    ? children
    : shape
      ? null
      : (slotted ? iconElement(children) : isValidElement(children) && children.type === 'svg')
        ? drawIcon(children as IconElement)
        : children;

  const renderButton = (reasonId?: string) => (
    <button
      {...rest}
      {...filledFocus}
      ref={ref as Ref<HTMLButtonElement>}
      type={type ?? 'button'}
      disabled={unavailable ? undefined : disabled}
      aria-disabled={unavailable || pending ? true : rest['aria-disabled']}
      aria-pressed={toggle ? pressed : rest['aria-pressed']}
      aria-busy={status ? pending || undefined : rest['aria-busy']}
      {...(status ? statusKeyHandlers(rest as ActionHandlers, heldKeys.current, pending) : undefined)}
      aria-describedby={describedBy(reasonId)}
      onClick={pending ? swallowClick : unavailable ? blockClick : onClick}
      className={classes}
    >
      {leading}
      {wrapLabel ? <OpticalLabel className="leading-[var(--text-rop-label--line-height)]">{content}</OpticalLabel> : content}
      {trailing}
      {description(reasonId)}
    </button>
  );
  return explained ? <Explained reason={reason} label={label} render={renderButton} /> : renderButton();
});

interface ExplainedProps {
  reason: string | undefined;
  label: string | undefined;
  render: (reasonId: string) => ReactElement;
}

/**
 * The hint of a `Button` that takes a `disabledReason` or a `labelDisplay`, and the id of its description. A component of
 * its own, so that a button without them calls no extra hook (its ids and its markup stay what they were). Without a
 * reason the button acts when pressed, and the press closes the hint; with one a tap still shows it.
 */
function Explained({ reason, label, render }: ExplainedProps) {
  const reasonId = useId();
  return (
    <ReasonHint reason={reason} label={label} closeOnPress={label !== undefined && reason === undefined}>
      {render(reasonId)}
    </ReasonHint>
  );
}
