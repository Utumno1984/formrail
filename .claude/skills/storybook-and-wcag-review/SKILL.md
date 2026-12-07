---
name: storybook-and-wcag-review
description: WCAG and QA checklist for Storybook stories (Primitives, Forms, Floorplans) — use it every time you write or modify a story, before opening or updating a PR.
---

# Storybook and WCAG review

Applies to every story in `Primitives/*`, `Forms/*`, `Floorplans/*` (not to the internal
fixtures of `Internal/Harness`, which are not published and do not follow this checklist).

## WCAG check

Every time you work on a component or on its story, check:

- **`aria-live` regions**: announcements of loading, errors and dynamic count changes (e.g. the
  result count of `ListReportTable`) are really inside a live region, with `role`/`aria-live`
  consistent with the urgency (`polite` for counts, `assertive`/`alert` for blocking errors) —
  and they fire only once per observable change, not on every render.
- **`:focus-visible`**: every new interactive element has a focus indicator visible only from
  the keyboard (never on click, the same `focus-visible:` convention already used on
  `Button`/`Field`), with non-text contrast ≥3:1 (WCAG 1.4.11) against the background it can
  actually fall on.
- No axe violation on the story (the e2e harness already checks it via
  `expectNoA11yViolations`): a new story must go through it, not be excluded from it.

## Optical QA

A check "by eye" or an already green visual baseline is not enough to catch a polish defect:
visual regression only compares against a previous screenshot, which may already contain the
defect. For every component with text in a fixed-height box (buttons, pills/chips, badges, tabs)
or with adjacent elements (label/control, border/content, two controls side by side), measure
with a Playwright script against Storybook (`getBoundingClientRect`, never a visual reading or a
screenshot):

- **Vertical centring of the text** in its box (a gap ≤ 1px between the space above and below
  the measured text, unless a different value is declared in the design — not "it looks
  centred").
- **Minimum distance between adjacent elements** compared with the one declared in the design
  (no real overlap measured) — the `:focus-visible` ring of a control counts as an element that
  can touch the one above/beside it, check it with focus active too.

Three real cases that this rule should have caught before they reached the maintainer: a story's
demo frame without padding overlapping the content; the focus ring of `Input` touching the label
above it (measured gap: 0px); the text of a `ListReportFilterBar` pill not optically centred,
because the treatment already applied to `Button` (`TextLabel` wrapper, line-height 1 + a 1px
optical offset, commit `5cb1df1`) had not been extended to the pill.

The measurement script can stay temporary (outside the repository, or deleted at the end of the
work); if the check must stay permanent, promote it to a real e2e test in `e2e/`.

## Anchored floating elements

Applies to every hint, tooltip, popover or other floating element that is positioned next to an
anchor, in a component of the library or in an in-house one. A positioning library gives most of
the behaviours below for free; a hand-positioned element must prove each of them. This checklist is
closed: the developer covers **every item in the first round**, each with its own e2e test (Playwright,
against Storybook or a minimal test page), and QA checks the whole list in one pass. Overlay rules
(z-index scale, focus return, no DOM leak) stay those of the "Overlays" domain rules in `CLAUDE.md`.

- **Scroll of the window and of an ancestor container**: scroll each one while the element is open;
  the element stays attached to the anchor (measured with `getBoundingClientRect`), or closes
  explicitly. Test: scroll window, scroll ancestor, assert the distance from the anchor.
- **Scroll of a non-ancestor container**: scroll a container that does not contain the anchor; the
  element does not move away from the anchor and is not closed by an unrelated scroll. Test: scroll a
  sibling container, assert position and open state unchanged.
- **Layout shift with no scroll**: insert content above the anchor, then remove it, while the element
  is open; the element follows the anchor both times. Test: insert, assert the position, remove,
  assert the position again.
- **Window resize and device rotation**: resize the viewport and swap its width and height; the
  element is repositioned and stays inside the viewport. Test: `setViewportSize` to a smaller size,
  then to a rotated size, assert the position and that the element is inside the viewport.
- **Flipping at each viewport edge**: place the anchor at the top, bottom, left and right edge; the
  element flips or shifts and is never clipped. Test: one case per edge, assert the element is inside
  the viewport and does not cover the anchor.
- **RTL**: with `dir="rtl"` the placement and the flipping mirror, and the arrow, if any, follows.
  Test: the same placement assertions under `dir="rtl"`.
- **Nesting in a modal Dialog or Sheet**: the element opens above the modal (z-index scale) and
  Escape closes only the floating element, not the Dialog or Sheet below. Test: open inside a Dialog
  and inside a Sheet, press Escape once, assert the element is closed and the modal is still open.
- **Open from keyboard, mouse and touch, close and reopen**: each input opens it, each input closes it,
  and it opens again correctly afterwards (no stale position or state). Test: one open, close and
  reopen cycle per input method.
- **No listener or observer left after close and unmount**: scroll, resize and `visualViewport`
  listeners, `ResizeObserver`, `MutationObserver` and timers are removed on close and on unmount.
  Test: spy on `addEventListener`/`removeEventListener` and on the observers, assert the counts
  balance after close and after unmount.
- **`aria-describedby` and accessible name unchanged**: opening the element does not change the
  accessible name of the anchor, and `aria-describedby` points to the element only while it exists in
  the DOM. Test: read the accessible name and `aria-describedby` before, while open and after close.
- **Forced colours and reduced motion**: with `forced-colors: active` the element keeps a visible
  border and readable text, and with `prefers-reduced-motion: reduce` it appears and disappears
  without a transition (Motion rule in `CLAUDE.md`). Test: `page.emulateMedia({ forcedColors:
  'active' })` and `page.emulateMedia({ reducedMotion: 'reduce' })`, assert border and transition.

## Tests and QA

Before opening or updating a PR:

- `npm run check` green (lint + types + build + unit).
- The e2e tests touched by the change green locally; the complete e2e suite is run by CI, which
  must be green. If the component has a wide impact (overlay, List Report, Object Page), the
  visual snapshot is updated and the complete visual suite is also left to CI.
- No temporary debug file (ad-hoc scripts, trial screenshots, test branches/PRs) remains in the
  repository or on GitHub at the end of the work: clean up before delivering, consistent with the
  convention already used for live smoke tests in `CLAUDE.md`.
