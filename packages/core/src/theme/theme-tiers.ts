/**
 * The hand-written classification of every theme token, keyed by its semantic key (`color.primary`).
 * Names, defaults and formulas are NOT written here: they come from tokens.css through the generated
 * manifest. A token added to tokens.css must be classified here, or theme-manifest.test.ts fails.
 *
 * - `primary`: a parameter the Theme Builder shows first. Never a derived token.
 * - `advanced`: an override shown in the collapsed "Advanced" group (derived tokens included).
 * - `fixed`: not themable from the builder; `reason` says why.
 */
export type ThemeTier = 'primary' | 'advanced' | 'fixed';

export type ThemeTokenType =
  | 'color'
  | 'length'
  | 'number'
  | 'font-family'
  | 'font-weight'
  | 'duration'
  | 'easing'
  | 'z-index'
  | 'shadow'
  // An `animation` shorthand (`--animate-rop-*`): fixed, never edited, but typed all the same.
  | 'animation';

/**
 * - `contrast`: this token, drawn on the token `on`, keeps at least `min`:1 (WCAG contrast ratio).
 * - `order`: this token stays lighter / larger / smaller than the token `than`.
 * - `range`: the value stays within `min`..`max` (inclusive), in `unit` when it is a length (a `rem` default is
 *   read at 16px); a plain number otherwise.
 */
export type ThemeConstraint =
  | { kind: 'contrast'; on: string; min: number }
  | { kind: 'order'; relation: 'lighter-than' | 'larger-than' | 'smaller-than'; than: string }
  | { kind: 'range'; min?: number; max?: number; unit?: 'px' };

export interface ThemeTierEntry {
  tier: ThemeTier;
  type: ThemeTokenType;
  constraints?: readonly ThemeConstraint[];
  /** Required for `fixed`. */
  reason?: string;
  /** `false` when the value is compiled into the CSS (a container query threshold): a runtime override has no effect. */
  runtime?: false;
  /** `root` when the value is resolved on `:root` only: an override on a scoped wrapper has no effect. */
  scope?: 'root';
}

const contrast = (on: string, min: number): ThemeConstraint => ({ kind: 'contrast', on, min });
const order = (relation: 'lighter-than' | 'larger-than' | 'smaller-than', than: string): ThemeConstraint => ({ kind: 'order', relation, than });
const primary = (type: ThemeTokenType, ...constraints: ThemeConstraint[]): ThemeTierEntry => ({ tier: 'primary', type, constraints });
const advanced = (type: ThemeTokenType, ...constraints: ThemeConstraint[]): ThemeTierEntry => ({ tier: 'advanced', type, constraints });
const range = (min: number, max: number): ThemeConstraint => ({ kind: 'range', min, max, unit: 'px' });
const fixed = (type: ThemeTokenType, reason: string, extra: Partial<ThemeTierEntry> = {}): ThemeTierEntry => ({ tier: 'fixed', type, reason, ...extra });

const BLUE_SCALE = 'The internal primary scale, resolved on :root and independent of color.primary: theme color.primary instead.';
const Z_INDEX = 'A system invariant: sticky < overlay < modal < popover < toast < tooltip (a popover always above a modal).';
const ANIMATE = 'An animation shorthand resolved on :root, built from the motion.* durations and easings: theme those instead.';

export const THEME_TIERS: Readonly<Record<string, ThemeTierEntry>> = {
  // Primary colours: each one is checked by a contrast or ordering constraint (as foreground or background).
  'color.primary': primary('color', contrast('color.surface', 3)),
  'color.primary-contrast': primary('color', contrast('color.primary', 4.5)),
  'color.focus': primary('color', contrast('color.surface', 3), contrast('color.surface-subtle', 3), contrast('color.primary-subtle', 3)),
  'color.focus-item': advanced('color'),
  'color.focus-link': advanced('color'),
  'color.surface': primary('color'),
  'color.surface-subtle': primary('color'),
  'color.text': primary('color', contrast('color.surface', 4.5), contrast('color.surface-subtle', 4.5)),
  'color.text-muted': primary('color', contrast('color.surface', 4.5), contrast('color.surface-subtle', 4.5)),
  'color.border': primary('color', contrast('color.surface', 3)),
  'color.border-subtle': primary('color', order('lighter-than', 'color.border')),
  'color.info': primary('color', contrast('color.surface', 4.5)),
  'color.success': primary('color', contrast('color.surface', 4.5)),
  'color.warning': primary('color', contrast('color.surface', 4.5)),
  'color.error': primary('color', contrast('color.surface', 4.5)),
  // The disabled look (#876): base tokens, never derived from the primary; the content stays lighter than an enabled outline.
  'color.disabled-content': advanced('color', order('lighter-than', 'color.border')),
  'color.disabled-surface': advanced('color'),
  'font.sans': primary('font-family'),

  // Derived colours (`@theme reference`): advanced overrides of a computed default.
  'color.surface-pressed': advanced('color'),
  'color.primary-hover': advanced('color'),
  'color.primary-active': advanced('color'),
  // Text in the primary colour on a neutral surface (#1134); hover and pressed are mixed from it.
  'color.primary-text': advanced('color', contrast('color.surface', 4.5)),
  'color.primary-text-hover': advanced('color'),
  'color.primary-text-active': advanced('color'),
  'color.primary-subtle': advanced('color'),
  'color.primary-subtle-hover': advanced('color'),
  'color.primary-muted': advanced('color'),
  'color.error-hover': advanced('color'),
  'color.error-active': advanced('color'),
  'color.focus-link-text': advanced('color', contrast('color.focus-link', 4.5)),
  'color.readonly-surface': advanced('color'),
  'color.readonly-indicator': advanced('color'),
  // One ink for a light bordered control (#932): border, label and icons of a secondary Button.
  'color.control-ink': advanced('color', contrast('color.surface', 4.5), contrast('color.surface-subtle', 4.5)),

  'color.blue-50': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-100': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-200': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-300': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-400': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-500': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-600': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-700': fixed('color', BLUE_SCALE, { scope: 'root' }),
  'color.blue-800': fixed('color', BLUE_SCALE, { scope: 'root' }),

  // Typography.
  'font.mono': advanced('font-family'),
  'text.caption': advanced('length'),
  'text.caption-line-height': advanced('length'),
  'text.body': advanced('length'),
  'text.body-line-height': advanced('length'),
  'text.control': advanced('length', range(12, 20)),
  'text.control-line-height': advanced('length'),
  'text.control-touch': fixed('length', 'iOS Safari zooms the page when a focused field is under 16px.', {
    constraints: [{ kind: 'range', min: 16, unit: 'px' }],
  }),
  'text.label': advanced('length'),
  'text.label-line-height': advanced('length'),
  'text.title-sm': advanced('length'),
  'text.title-sm-line-height': advanced('length'),
  'text.title-md': advanced('length'),
  'text.title-md-line-height': advanced('length'),
  'text.title-lg': advanced('length'),
  'text.title-lg-line-height': advanced('length'),

  // Icon sizes: a strictly increasing scale; each size between half and one and a half times its default.
  'icon.xs': advanced('length', range(6, 18), order('smaller-than', 'icon.sm')),
  'icon.sm': advanced('length', range(8, 24), order('larger-than', 'icon.xs'), order('smaller-than', 'icon.md')),
  'icon.md': advanced('length', range(10, 30), order('larger-than', 'icon.sm'), order('smaller-than', 'icon.lg')),
  'icon.lg': advanced('length', range(12, 36), order('larger-than', 'icon.md'), order('smaller-than', 'icon.xl')),
  'icon.xl': advanced('length', range(16, 48), order('larger-than', 'icon.lg')),

  // Form rhythm and shape.
  'space.field-message-offset': advanced('length'),
  'space.field-message-gap': advanced('length'),
  'space.field-gap': advanced('length'),
  'radius.sm': advanced('length'),
  'radius.md': advanced('length'),
  'radius.lg': advanced('length'),

  // The keyboard focus: its line, its corners, the marks of a list item and of a link.
  'focus.width': advanced('length'),
  'focus.radius': advanced('length'),
  'focus.item-bar': advanced('length'),
  'focus.item-line': advanced('length'),
  'focus.link-underline': advanced('length'),

  'container.description-list': fixed('length', 'A container query threshold, compiled into the CSS at build time.', { runtime: false }),

  'z-index.sticky': fixed('z-index', Z_INDEX),
  'z-index.overlay': fixed('z-index', Z_INDEX),
  'z-index.modal': fixed('z-index', Z_INDEX),
  'z-index.popover': fixed('z-index', Z_INDEX),
  'z-index.toast': fixed('z-index', Z_INDEX),
  'z-index.tooltip': fixed('z-index', Z_INDEX),

  // Motion: durations and easings are advanced; the animation shorthands built from them are fixed.
  'motion.feedback-duration': advanced('duration'),
  'motion.feedback-easing': advanced('easing'),
  'motion.overlay-duration': advanced('duration'),
  'motion.overlay-easing': advanced('easing'),
  'motion.progress-duration': advanced('duration'),
  'motion.skeleton-duration': advanced('duration'),
  'motion.skeleton-easing': advanced('easing'),
  'motion.spinner-duration': advanced('duration'),
  'motion.spinner-easing': advanced('easing'),
  'motion.disclosure-duration': advanced('duration'),
  'motion.disclosure-easing': advanced('easing'),
  'motion.toast-duration': advanced('duration'),
  'motion.toast-easing': advanced('easing'),
  'animate.overlay-in': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.overlay-out': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.modal-in': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.modal-out': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.modal-hold': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.progress-indeterminate': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.skeleton-pulse': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.spinner': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.disclosure-down': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.disclosure-up': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.toast-in': fixed('animation', ANIMATE, { scope: 'root' }),
  'animate.toast-out': fixed('animation', ANIMATE, { scope: 'root' }),
};
