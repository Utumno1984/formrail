// Icons the system itself uses (close button, chevrons, Message Strip...). Drawn from scratch for
// this project on a 24x24 grid with `currentColor`; NOT exported from src/index.ts and not part
// of the public API. Feed them to <Icon>, which sizes them and handles the ARIA semantics.
import type { ReactElement, SVGProps } from 'react';

type SvgElement = ReactElement<SVGProps<SVGSVGElement>>;

const stroke = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

// The shapes of `statusIcons`, each a constant of its own: a Button pays for these and not for
// the whole of `internalIcons`, which reuses them.
const successIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 3 3 5-6" />
  </svg>
))();
const warningIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <path d="M12 3.5 2.5 20h19z" />
    <path d="M12 10v5m0 2.5v.01" />
  </svg>
))();
const errorIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <circle cx="12" cy="12" r="9" />
    <path d="m9 9 6 6m0-6-6 6" />
  </svg>
))();

/**
 * What a Button draws in place of its icon, by status. Always one `<svg>`: the Object Page tells an icon-only button by its
 * direct `svg` child, which the `Spinner` component (a `<span>`) is not. The spinner turns as that one does.
 */
export const statusIcons = /* @__PURE__ */ (() => ({
  pending: (
    <svg {...stroke} strokeWidth={3} className="motion-safe:animate-rop-spinner">
      <circle cx="12" cy="12" r="9" opacity="0.25" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  ),
  success: successIcon,
  error: errorIcon,
  partial: warningIcon,
}) satisfies Record<string, SvgElement>)();

// Built by a call marked pure: the `...stroke` spreads are not provably side-effect free for the
// bundler, so a bare object literal would stay in every bundle that includes this module.
export const internalIcons = /* @__PURE__ */ (() => ({
  close: (
    <svg {...stroke}>
      <path d="m6 6 12 12m0-12L6 18" />
    </svg>
  ),
  'chevron-down': (
    <svg {...stroke}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  ),
  check: (
    <svg {...stroke}>
      <path d="M5 12.5 9.5 17 19 7.5" />
    </svg>
  ),
  info: (
    <svg {...stroke}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-9.5v.01" />
    </svg>
  ),
  success: successIcon,
  warning: warningIcon,
  error: errorIcon,
}) satisfies Record<string, SvgElement>)();

export type InternalIconName = keyof typeof internalIcons;

// Kept out of `internalIcons`: that object is bundled whole by every control that uses one of its
// icons, so the NumberInput steppers would grow all of them (bundle budget).
export const stepperIcons = /* @__PURE__ */ (() => ({
  plus: (
    <svg {...stroke}>
      <path d="M12 5v14m-7-7h14" />
    </svg>
  ),
  minus: (
    <svg {...stroke}>
      <path d="M5 12h14" />
    </svg>
  ),
}) satisfies Record<string, SvgElement>)();

// Kept apart for the same reason: only the row actions trigger of the List Report table uses it.
// Three dots in a row ("more actions"), drawn as filled circles on the same 24x24 grid.
export const moreIcon = /* @__PURE__ */ (() => (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
))();

// Kept apart for the same reason: only the trigger of the app shell's navigation Sheet uses it. Three lines
// ("open the navigation"), on the same 24x24 stroke grid as `internalIcons`.
export const navMenuIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
))();

// Kept apart for the same reason: only the header of the Object Page uses it. An arrow to where the page was opened from;
// decorative (the control has a name), and mirrored right to left by the header.
export const backIcon = /* @__PURE__ */ (() => (
  <svg {...stroke} aria-hidden="true">
    <path d="M20 12H4m7-7-7 7 7 7" />
  </svg>
))();

// Kept apart for the same reason: the search box of the List Report, and the mark of a dangerous item of a menu.
export const searchIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </svg>
))();
export const trashIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
))();

// Kept apart for the same reason: only the List Report uses them. A bolt ("actions") and a funnel (what narrows a list).
export const actionsIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <path d="M13 3 5 14h6l-1 7 8-11h-6z" />
  </svg>
))();
export const funnelIcon = /* @__PURE__ */ (() => (
  <svg {...stroke}>
    <path d="M4 5h16l-6.5 7.5V18l-3 2v-7.5z" />
  </svg>
))();
