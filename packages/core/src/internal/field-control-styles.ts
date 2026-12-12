import { FOCUS_RING_INSET, FOCUS_RING_INVALID } from './focus-ring';
// Class shared by every form control that a `Field` can mark invalid (Input, Select, Combobox).
// A full literal: the CSS build scans the sources for utilities, and this file is scanned (unlike
// `combobox/Combobox.tsx`). Pass it to `cn(...)` at render time, never concatenate it into a
// top-level class string: a `"..." + CONST` is not tree-shakable, so it would stay in every
// per-import bundle (bundle budget).

/** The border of a control carrying `aria-invalid`; disabled, it is the grey of the disabled look (#876), whatever the order of the rules. */
export const CONTROL_INVALID = 'aria-invalid:not-disabled:border-rop-error';

// Box of the text controls (Input, Textarea). The library ships no preflight (boxes are content-box)
// and a guard forbids a box-sizing reset: so no `w-full` / `h-*` here, which padding would push past
// the Field. The width is the one the Field's column gives it (a stretched flex item). The keyboard
// focus indicator is a 2px line on the border, inside the box (#1032): in the error colour when the control
// is invalid. CONTROL_INVALID holds the border only: the Select and the Combobox, which share it, join the same two
// focus constants to their own box (#1034). Vertical padding is the caller's.
//
// Width cap (#909). `max-width: 100%` limits the box that `box-sizing` names: on a content-box control (a text
// `<input>`, a `<textarea>`, a `<div>`) that is the content box, so in a column narrower than the control the padding
// and the border went past it, by up to 26px. The cap is the container's stretch size instead, `max-width: stretch`
// (`-webkit-fill-available` / `-moz-available` in engines that have only the prefixed name): it is the size that
// makes the MARGIN box fill the container, so it holds whatever the box-sizing (the UA's `border-box` on a
// `<button>` or an `<input type="search">`, or a host app's reset) and whatever the padding (a consumer `pe-9`).
// Where the control fits, it is the same as before, so nothing moves inside a `Field` or anywhere it was not too
// wide. Being the margin box's size, it follows the margins: a negative margin (`-mx-2`) widens it by that much, as
// it widens a block box. A `calc(100% - padding - border)` cap was not used: it is right only for a content-box control with
// exactly that padding, and makes every border-box one narrower than its container.
// How: the value lives in `--rop-fill-max-w`, set only under `@supports` of that same value (progressive
// enhancement, spec 1.13.6); without support the fallback is the old `100%`. A single `max-w-*` class, so a
// consumer `max-w-*` still replaces it in `cn()`. The same literal is repeated in every control that uses it
// (Combobox, MultiSelect, NumberInput, the Select trigger, Button): full literals, for the CSS build's scan.
/** Shared box of `Input` and `Textarea`: border, radius, horizontal padding, type, focus ring, read-only look. */
export const TEXT_CONTROL_BOX = /* @__PURE__ */ (() =>
  'block max-w-[var(--rop-fill-max-w,100%)] supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] supports-[max-width:stretch]:[--rop-fill-max-w:stretch] ' +
  'min-w-0 rounded-rop-md border border-rop-border bg-rop-surface px-3 font-rop-sans text-rop-control-responsive text-rop-text ' +
  'placeholder:text-rop-text-muted ' + FOCUS_RING_INSET + ' ' + FOCUS_RING_INVALID + ' ' +
  'read-only:bg-rop-readonly-surface read-only:not-disabled:border-dashed ' +
  'disabled:cursor-not-allowed disabled:border-rop-disabled-content disabled:bg-rop-disabled-surface disabled:text-rop-disabled-content disabled:placeholder:text-rop-disabled-content forced-colors:disabled:text-[GrayText] forced-colors:disabled:border-[GrayText]')();
