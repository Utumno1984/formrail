# Formrail design principles

Formrail is an open-source React design system for two enterprise UI patterns: the **List Report** (a list
with filters, selection and bulk actions) and the **Object Page** (an editor with anchored sections, a sticky
save bar and a guard against losing unsaved changes). This document is its UX/UI standard: ten principles
that explain *why* the components behave as they do, and that every new component, ticket and code review is
checked against. Consuming applications can adopt them as a page standard for the screens they build on
Formrail.

The principles are a maintainer decision (2026-11-28). Each one is short on purpose: the detailed rules of each
component live in the [specification](planning/design-system-spec.md), and this document links to them instead
of repeating them.

**Contents**

- [How to use this document](#how-to-use-this-document)
- [Levels](#levels)
- [1. Spatial stability](#1-spatial-stability)
- [2. Adaptive density and control hierarchy](#2-adaptive-density-and-control-hierarchy)
- [3. Overflow and truncation affordance](#3-overflow-and-truncation-affordance)
- [4. Off-screen state visibility](#4-off-screen-state-visibility)
- [5. Fast reversibility instead of blocking modals](#5-fast-reversibility-instead-of-blocking-modals)
- [6. Mouse, keyboard and touch parity](#6-mouse-keyboard-and-touch-parity)
- [7. Progressive disclosure](#7-progressive-disclosure)
- [8. Contextual actions and action hierarchy](#8-contextual-actions-and-action-hierarchy)
- [9. Multi-step flows (few choices per step)](#9-multi-step-flows-few-choices-per-step)
- [10. Mobile: selection, input and overlays](#10-mobile-selection-input-and-overlays)
- [Precedence when principles conflict](#precedence-when-principles-conflict)
- [Classifying review findings](#classifying-review-findings)

## How to use this document

- **Every principle has the same structure.** A level (see [Levels](#levels)), a one-paragraph statement, the
  reason behind it, the mandatory rules, objective checks under "How to verify", the allowed exceptions, the
  components that already implement it and the related rules elsewhere in the repository.
- **Tickets cite principles by number and name** in their acceptance criteria, for example "Applicable design
  principles: 1. Spatial stability; 6. Mouse, keyboard and touch parity". The "How to verify" checks of each cited
  principle are written so that they turn directly into acceptance criteria: an end-to-end test, a measurement or
  a scripted keyboard sequence, never "check that it looks right".
- **Code review checks the principles the ticket cites**, and reports what it finds with the vocabulary of
  [Classifying review findings](#classifying-review-findings).
- **What this document does not repeat.** The rules of each component are in
  [§1 of the specification](planning/design-system-spec.md); the cross-cutting robustness rules (absent values,
  locale, RTL, IME composition) are in
  [§1.13](planning/design-system-spec.md#113-cross-cutting-robustness-rules--difficulty-low-to-apply-high-to-retrofit);
  the browser policy and the motion principles (progressive enhancement, animations that explain a change of state
  and never cause a layout shift) are in the
  [Progressive-enhancement rule, §1.13.6](planning/design-system-spec.md#1136-progressive-enhancement-rule).
- **Issue numbers are pointers, not requirements.** "Planned in #729" means the behaviour is decided and its
  implementation is tracked in that issue of the public tracker; the requirement itself is the text of this
  document. Under "Already implemented in", files are cited with their exported names, never with line numbers.
- **Measurement vocabulary used below.** The named viewports are 375 × 667, 768 × 1024 and 1280 × 800 (`VIEWPORTS`
  in [`e2e/helpers/viewports.ts`](../e2e/helpers/viewports.ts)), plus 320 px as the narrowest supported width.
  A *phone device profile* means `hover: none` and `pointer: coarse`; Playwright's `hasTouch` option alone does not
  change those media features, so a test asserts them with `matchMedia` before relying on them. The geometry
  helpers (`expectFocusRingVisible`, `expectNoHorizontalOverflow`, `expectSingleScroller`) are in
  [`e2e/helpers/geometry.ts`](../e2e/helpers/geometry.ts).

## Levels

Each principle has one of three levels (maintainer decision, 2026-11-28).

- **constraint (non-negotiable).** It holds for every component and every screen. A component that cannot meet
  it has a defect; no ticket can waive it. A constraint may be scoped (principle 10 applies below 768 px of
  viewport width), and inside its scope it is just as binding.
- **default (a deviation needs a written rationale in the ticket).** It holds unless the ticket that introduces or
  changes the component states why it does not, and what replaces it. In a consuming application, the rationale
  goes wherever the team records its design decisions. A deviation without a written, specific rationale is a
  review finding.
- **pattern (offered by the library, not imposed).** The library provides the pattern and documents it; nothing
  forces a component or a consumer to adopt it. For a pattern, the "Mandatory rules" are the rules that bind a
  component or a consumer *once it uses the pattern*: they are not an obligation on every component.

## 1. Spatial stability

**Level:** default (a deviation needs a written rationale in the ticket)

### Statement

Nothing outside the element the user is interacting with moves because of an asynchronous or system state
change. The logic is the same as Cumulative Layout Shift: content the user summons, such as an accordion they
open, may push what is below it; content that arrives on its own, such as data, a validation message or a status,
may not.

The element the user interacts with keeps its footprint across its own states (rest, pressed, pending, outcome,
error): a state changes its icon, fill or colour, never its size, and so never moves its neighbours.

### Why

A shift moves the target between the moment the user aims and the moment they click or tap, so they hit the
wrong row or the wrong button. It loses the reading position, and it makes geometry and visual regression tests
flaky. On data-entry screens that are used for hours, small jumps add up to fatigue and to errors.

A control that grows when it is pressed moves away from under the pointer that is about to press it again. Cumulative
Layout Shift does not report it: [shifts within 500 ms of a click or a tap are left out](https://web.dev/articles/cls).

### Mandatory rules

- **Reserve or overlap, decided explicitly.** Every component that shows content conditionally chooses one of two
  strategies and documents the choice:
  - *reserve*: the space exists before the content. For content that is frequent, predictable and small: a field
    message, a status row, the save bar.
  - *overlap*: the content is drawn above the page and takes no space. For content that is transient or summoned by
    the user: Toast, Popover, Tooltip, Menu.
- **An overlap never covers the focus.** A component that overlaps the page provides `scroll-padding` (or an
  equivalent clearance) so that the focused element is never hidden behind it, as WCAG 2.4.11 Focus Not Obscured
  (Minimum) requires.
- **Reserved space is sized to the content it waits for.** The reserved height equals the height of the content
  when it is shown (within 1 px), in the layout of the current viewport. It is never a generous margin that turns
  into an empty area. Content that exceeds the reservation, such as an error that wraps onto two lines, grows the
  component: that growth is accepted, and the content is never clipped to keep the geometry.
- **Field rhythm.** Planned in [#729](https://github.com/Utumno1984/formrail/issues/729): the distance between two
  stacked fields is one library token of 32 px, from the bottom of a control to the top of the next label, the same
  with or without help or reason text. The space reserved for the error message sits inside that distance instead
  of adding to it: 4 px from the control to the message line, then the message line, then the remaining space to
  the next label. The label sits 8 px above its control. When an error appears, nothing below the field moves, and
  the message reads as part of its own field rather than of the next one.
- **Dynamic states do not move the frame.** Headers, toolbars and containers keep their geometry across their
  dynamic states: active filters, single and multiple selection, contextual actions shown, error. A state change
  causes no layout shift, does not truncate a label that fitted before, and does not move the visual axis (the line
  on which titles and actions are aligned stays where it was).
- **Replace, don't add.** A status (spinner, check, cross) takes the place of the leading icon; it is never added next
  to the label. An action that can show a status and has no icon reserves the slot in every state.
- **A label that must change has the room of the longest one**: both labels in one grid cell, the inactive one with
  `visibility: hidden`. Otherwise the state moves to the icon. A toggle with a fixed label (see
  [principle 8](#8-contextual-actions-and-action-hierarchy)) does not need it.
- **Figures that update** (amounts, totals, quantities, counts) use tabular figures
  (`font-variant-numeric: tabular-nums`).
- **A new scroller reserves its scrollbar**, so its content does not reflow when the scrollbar appears:
  [`scrollbar-gutter: stable`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scrollbar-gutter),
  or `overflow-y: scroll` when the content can also be wider than the scroller. `scrollbar-gutter` is not Baseline Widely
  available yet: it goes behind `@supports` or has a reviewed allowlist entry, as the
  [progressive-enhancement rule](planning/design-system-spec.md#1136-progressive-enhancement-rule) asks. No effect with
  scrollbars drawn over the content, which take no room.
- **Selected or hovered text keeps its weight**, unless the width of the heavier weight is reserved, or the box has a
  set size with room for it (a day of `Calendar`).

### How to verify

- Record the bounding boxes (`getBoundingClientRect`) of the elements outside the interacted one before and after
  the state change, at 375, 768 and 1280 px. The top and the height of each are unchanged, within 1 px.
- Reserved space: the height of the slot when empty equals its height with one line of content shown, within
  1 px, at each named viewport.
- Overlap: with the overlapping element shown, the box of the focused element does not intersect it, and
  `expectFocusRingVisible` passes on the focused element.
- Dynamic states: capture the boxes of a header or toolbar in each state (no filter, an active filter, one row
  selected, several rows selected, error) and compare them; every label that was not truncated before still has
  `scrollWidth <= clientWidth`.
- The interacted control: after `document.fonts.ready`, record the boxes of the control and of its neighbours. Click or
  tap it, wait for every state it goes through (pressed, pending, outcome), then click or tap it again. Every box is
  unchanged within 0.5 px (stricter than the 1 px above: the control is pressed again in place), at 375, 768 and
  1280 px, also with the longest translation available. When a story shows the
  states side by side, compare the width and the height of the same control across them. Precedents:
  [`e2e/button-action-status.spec.ts`](../e2e/button-action-status.spec.ts) and
  [`e2e/button-pressed.spec.ts`](../e2e/button-pressed.spec.ts).
- Precedents: [`e2e/list-report-table-states.spec.ts`](../e2e/list-report-table-states.spec.ts) (one footprint
  across loading, empty, error and data), [`e2e/object-page-focus-not-obscured.spec.ts`](../e2e/object-page-focus-not-obscured.spec.ts),
  [`e2e/list-report-focus-scroll-padding.spec.ts`](../e2e/list-report-focus-scroll-padding.spec.ts),
  [`e2e/field-stacked-error-spacing.spec.ts`](../e2e/field-stacked-error-spacing.spec.ts) (the stacked-field
  spacing before [#729](https://github.com/Utumno1984/formrail/issues/729): it measures today's distances, and changes to the 32/4/8 px rhythm with
  that issue).

### Allowed exceptions

- Content opened by the user (an accordion, a collapsible section, an expanded row) may push what follows it: the
  user caused the change and expects it.
- A layout chosen from the viewport or the container size, at mount or at a breakpoint, is a layout and not a
  shift (see [1 vs 2](#precedence-when-principles-conflict)).
- A control whose form follows the input capability, such as an adaptive label, is a layout too (see
  [1 vs 6](#precedence-when-principles-conflict)).
- A control that opens content below itself (an accordion trigger) keeps its own box; the content it opens may push what
  follows.
- A message longer than its reservation grows its component (see the rule on reserved space above).
- A component whose slot only exists after mount cannot reserve its room in the server-rendered HTML. This is
  declared as a known limit of the component, as the save bar does below.

### Already implemented in

- [`packages/core/src/field/Field.tsx`](../packages/core/src/field/Field.tsx): `reserveMessageSpace` (on by
  default) reserves the error slot of a field, so a one-line error moves nothing below it.
- [`packages/core/src/list-report/ListReportFrame.tsx`](../packages/core/src/list-report/ListReportFrame.tsx): the
  selection bar is there only with a selection, below the table, which gives it its room from the bottom: nothing
  above it moves, and the selected row and the focus stay in view
  ([#750](https://github.com/Utumno1984/formrail/issues/750)).
- [`packages/core/src/object-page/ObjectPageFooter.tsx`](../packages/core/src/object-page/ObjectPageFooter.tsx):
  the sticky save bar takes the same space whether the form is dirty or not. Known limit: with server rendering,
  the footer slot only exists once the page has mounted, so the server HTML has no footer and no reserved room; it
  appears at hydration.
- [`packages/core/src/list-report/ListReportTableStates.tsx`](../packages/core/src/list-report/ListReportTableStates.tsx):
  the List Report keeps one footprint across loading, empty, error and data.
- [`packages/core/src/object-page/use-focus-not-obscured.ts`](../packages/core/src/object-page/use-focus-not-obscured.ts):
  `useFocusNotObscured` keeps a focused field clear of the anchor bar and of the save bar.
- [`packages/core/src/button/Button.tsx`](../packages/core/src/button/Button.tsx): `actionStatus` draws the status in
  the place of `leadingIcon`, or in an empty slot kept for it
  ([#844](https://github.com/Utumno1984/formrail/issues/844)); `pressed` changes the fill and, with `pressedIcon`, the
  icon, never the label or the box ([#1116](https://github.com/Utumno1984/formrail/issues/1116)).
- Tabular figures: the end-aligned columns of the List Report
  ([#1119](https://github.com/Utumno1984/formrail/issues/1119)), `numberCell`, `Calendar`, `Pagination`, `PageInfo`
  and the summary of `DescriptionList`.
- [`packages/core/src/list-report/ListReportTable.tsx`](../packages/core/src/list-report/ListReportTable.tsx):
  `scrollbarGutter="stable"` keeps the room of the vertical scrollbar
  ([#1120](https://github.com/Utumno1984/formrail/issues/1120)). It is opt-in: the default is `auto`.
- [`packages/core/src/internal/picker-parts.tsx`](../packages/core/src/internal/picker-parts.tsx): a chosen option turns
  bold in the room of an unseen bold copy of its label (internal, not used by a public component
  yet). `Tabs` has one weight in every state.
- The rule on a label that changes binds new components: no component of the library reserves the room of a second
  label yet.
- Known deviations: `ConfirmDialog` adds a spinner next to its label while pending, until
  [#849](https://github.com/Utumno1984/formrail/issues/849); the current link of `ObjectPageAnchorBar` is heavier than
  the others with no width reserved, until [#727](https://github.com/Utumno1984/formrail/issues/727); so are the
  current link of `AppShellNav` and the current application of `AppSwitcher`, and the row count and the selection count
  of the List Report have no tabular figures, until [#1268](https://github.com/Utumno1984/formrail/issues/1268).

### Related rules

- Specification: the List Report footprint
  ([§1.1](planning/design-system-spec.md#11-list-report-list-with-filters--difficulty-medium-high)), the reserved
  status row ([§1.3](planning/design-system-spec.md#13-preview-panel-intermediate-panel-l2--difficulty-medium)),
  the sticky save bar ([§1.4](planning/design-system-spec.md#14-object-page-sectioned-editor-l3--difficulty-high)),
  the virtual keyboard
  ([§1.10](planning/design-system-spec.md#110-real-responsive-on-tabletmobile-not-a-blocking-gate--difficulty-medium-high-product-decision)),
  and the motion principles of [§1.13.6](planning/design-system-spec.md#1136-progressive-enhancement-rule), under
  which an animation never changes the layout footprint.
- Principles [3](#3-overflow-and-truncation-affordance) (a state change must not create a silent cut) and
  [4](#4-off-screen-state-visibility) (an indicator that appears must not push its neighbours).

## 2. Adaptive density and control hierarchy

**Level:** pattern (offered by the library, not imposed)

### Statement

On narrow or touch screens, secondary controls compact so that the main task keeps its room. For example, the
filters of a list move into a Sheet whose trigger shows the count of active filters, while the active filters stay
visible as chips. The density chosen under `pointer: coarse` stays overridable by the consumer.

### Why

A 375 px screen cannot show a desktop filter bar, a toolbar and the data at the same time. A plain reflow pushes
the data below the fold or shrinks the touch targets below a usable size. Compacting by hierarchy keeps the data
and the main action in view. Compaction has costs, though, in discoverability, in semantics and in focus, and they
must be paid on purpose rather than discovered by users.

### Mandatory rules

These rules bind a component or a consumer once it uses the pattern.

- **Discoverability.** Controls moved out of view have a labelled trigger that shows a count where a count helps
  ("Filters (2)").
- **Semantics.** The compact form keeps the semantics of the full one, or the change is declared. The filter pills
  of the List Report are a `radiogroup` today
  ([`packages/core/src/list-report/ListReportFilterBar.tsx`](../packages/core/src/list-report/ListReportFilterBar.tsx)):
  a compact form keeps that single-choice semantics, or states what replaces it.
- **Focus return.** Closing the Sheet returns the focus to its trigger.
- **Consumer override.** The density picked automatically under a coarse pointer can be overridden by the
  consumer, and the override is tested.

### How to verify

- Run at 375 px with a phone device profile (`hover: none`, `pointer: coarse`), as
  [`e2e/interaction-affordance-touch.spec.ts`](../e2e/interaction-affordance-touch.spec.ts) does, and assert the
  precondition with `matchMedia` first.
- Activate filters, then check that the count on the trigger equals the number of active filters and of the chips
  shown.
- Close the Sheet with Escape and with its close button: after each, `document.activeElement` is the trigger.
- With the consumer override set, the non-compact density is shown under the coarse pointer.
- Precedents: [`e2e/interaction-affordance-touch.spec.ts`](../e2e/interaction-affordance-touch.spec.ts),
  [`e2e/app-shell-compact-nav.spec.ts`](../e2e/app-shell-compact-nav.spec.ts).

### Allowed exceptions

- A component with too few secondary controls to compact (a single search field) does not need the pattern.
- When the hidden controls are actions rather than filters, the count may be omitted if it would carry no meaning;
  the label of the trigger still names what is behind it.

### Already implemented in

- [`packages/core/src/internal/modal.tsx`](../packages/core/src/internal/modal.tsx): the default close button of a
  Sheet grows to 44 × 44 px under a coarse pointer.
- [`packages/core/src/app-shell/AppShell.tsx`](../packages/core/src/app-shell/AppShell.tsx): below its breakpoint,
  the navigation of the app shell compacts into a Sheet opened from a labelled trigger, covered by
  [`e2e/app-shell-compact-nav.spec.ts`](../e2e/app-shell-compact-nav.spec.ts).
- See also [#752](https://github.com/Utumno1984/formrail/issues/752) (collapsible List Report filters on mobile) and
  [#767](https://github.com/Utumno1984/formrail/issues/767) (automatic, overridable density).

### Related rules

- Principles [3](#3-overflow-and-truncation-affordance) (compaction keeps the truncation affordance),
  [4](#4-off-screen-state-visibility) (active state stays in view) and
  [10](#10-mobile-selection-input-and-overlays) (the binding mobile rules for selection and overlays).
- Specification: Smart Filter Bar ([§1.2](planning/design-system-spec.md#12-smart-filter-bar--difficulty-medium)),
  responsive support
  ([§1.10](planning/design-system-spec.md#110-real-responsive-on-tabletmobile-not-a-blocking-gate--difficulty-medium-high-product-decision)).
- Not part of this principle: keeping the demo and test controls of a story apart from the operational controls of
  the component. That is a Storybook rule of the contributor guide
  ([`CLAUDE.md`, Technical conventions](../CLAUDE.md#technical-conventions)).

## 3. Overflow and truncation affordance

**Level:** default (a deviation needs a written rationale in the ticket)

### Statement

A cut is never silent: whenever content is clipped, by a scroll container, by an ellipsis or by the edge of the
screen, the interface shows that more exists and how to reach it.

### Why

A table cut at the edge of a phone looks complete, and a column the user never sees is a column whose data they
assume does not exist. An ellipsis with no way to read the rest hides data. A cut that is visible is an
invitation to scroll; a cut that is silent is a wrong reading of the data.

### Mandatory rules

- Horizontal scroll has an indicator on each clipped side (a fade or a shadow), declared as a token.
- Where it helps, a "+N columns" hint says how much is hidden.
- Ellipsis comes with a real `max-width` on the container, not with `text-overflow` alone.
- When the cut is at the edge of the screen rather than at the edge of a cell, an ellipsis alone is not enough: an
  edge indicator is needed.
- Indicators are placed with logical properties, so they mirror in right-to-left layouts (spec
  [§1.13.4](planning/design-system-spec.md#1134-rtl-not-guaranteed-for-now-door-left-open-at-low-cost): RTL is not
  guaranteed, but its cost is kept low).
- The truncation tooltip opens only on real hover or focus, never at mount.

### How to verify

- At 320 and 375 px, the edge indicator is present exactly when `scrollWidth > clientWidth` on the scroll
  container, on the side that is clipped; scrolled to the end, the end indicator is gone.
- After mount, with no pointer movement and no focus, no `role="tooltip"` element exists; after hover or focus on
  the truncated text, it does.
- A truncated cell never extends past its column: the right edge of its box is within the right edge of the column
  header box.
- Precedents: [`e2e/list-report-edge-shades.spec.ts`](../e2e/list-report-edge-shades.spec.ts),
  [`e2e/tabs-overflow.spec.ts`](../e2e/tabs-overflow.spec.ts),
  [`e2e/tooltip-gating-qa.spec.ts`](../e2e/tooltip-gating-qa.spec.ts),
  [`e2e/truncated-text.spec.ts`](../e2e/truncated-text.spec.ts).

### Allowed exceptions

- Vertical scrolling of a page or a list is native and expected: the rules on edge indicators apply to horizontal
  scroll and to text cuts.
- Content that is decorative rather than data (an illustration, a background) may be clipped without an indicator.

### Already implemented in

- [`packages/core/src/list-report/use-overflow-edges.ts`](../packages/core/src/list-report/use-overflow-edges.ts)
  with [`packages/core/src/list-report/ListReportTableEdges.tsx`](../packages/core/src/list-report/ListReportTableEdges.tsx):
  the edge shades of the List Report table, shown on the clipped side only.
- [`packages/core/src/internal/scroll-edges.tsx`](../packages/core/src/internal/scroll-edges.tsx): the overflow
  indicators of a tab list and of an Anchor Bar that do not fit, in place of the native scrollbar.
- [`packages/core/src/truncated-text/TruncatedText.tsx`](../packages/core/src/truncated-text/TruncatedText.tsx):
  `TruncatedText`, with a tooltip gated on real hover or focus.
- See also [#748](https://github.com/Utumno1984/formrail/issues/748) (indicator and "→ N columns" label for columns
  hidden sideways).

### Related rules

- Specification: truncated cells with a real `max-width` and the tooltip gated on the user event
  ([§1.1](planning/design-system-spec.md#11-list-report-list-with-filters--difficulty-medium-high)), logical
  properties ([§1.13.4](planning/design-system-spec.md#1134-rtl-not-guaranteed-for-now-door-left-open-at-low-cost)).
- Principles [2](#2-adaptive-density-and-control-hierarchy) (see [3 vs 2](#precedence-when-principles-conflict))
  and [6](#6-mouse-keyboard-and-touch-parity) (the hidden part is reachable on touch and from the keyboard too).

## 4. Off-screen state visibility

**Level:** default (a deviation needs a written rationale in the ticket)

### Statement

The state of what is not in view (a section scrolled away, a tab that is not selected, a control folded into a
menu or a sheet) is shown by an indicator that is in view: unsaved changes in the anchor bar, a count of errors, a
badge of active filters.

### Why

Users act on what they see. A save that fails because of an error in a collapsed section, a list that looks
incomplete because a filter is active out of view, a bulk action applied to selected rows that a filter hides:
each is a surprise that costs a round trip, or an action on the wrong data.

### Mandatory rules

- A marker never changes the accessible name of the element it marks. It is exposed through `aria-describedby` or
  as a separate text node, so that a query by name still finds the same element (the "Accessibility and tests"
  domain rule of the contributor guide).
- A marker that appears does not shift the layout ([principle 1](#1-spatial-stability)): it has a reserved slot,
  or it overlaps without covering the focus.
- A count matches the state it summarises, and it updates with that state.
- **Free and Pro.** The indicator itself (its slot, its accessible description, its count) is part of the free
  core. Computing it from dirty-tracking that stays free of echoes under asynchronous hydration, or from the Change
  Summary, belongs to the Pro package (spec [§3](planning/design-system-spec.md#3-free-vs-pro-segmentation):
  "Robust dirty-tracking with asynchronous hydration", "Advanced Change Summary"). A free component that shows
  "unsaved changes" shows the state it is given; it does not promise to tell a system echo from a user edit.

### How to verify

- The accessible name is identical before and after the marker appears: the element found with
  `getByRole(..., { name })` before the change is the same node after it.
- The marker text is reachable through `aria-describedby` (the element's accessible description contains it).
- The bounding boxes of the neighbours of the marker do not change (within 1 px) at 375 and 1280 px.
- A count equals the number of items it counts (for example, the errors listed by the summary equal the invalid
  fields).
- Precedents: [`packages/core/src/list-report/ListReport.count-pill.test.tsx`](../packages/core/src/list-report/ListReport.count-pill.test.tsx),
  [`e2e/object-page-error-summary.spec.ts`](../e2e/object-page-error-summary.spec.ts),
  [`e2e/list-report-selection.spec.ts`](../e2e/list-report-selection.spec.ts).

### Allowed exceptions

- Content with no state worth surfacing (a static, read-only section) needs no indicator.
- When the component cannot know the state (a section rendered by the consumer), it offers the slot and the
  consumer provides the state.

### Already implemented in

- [`packages/core/src/object-page/error-summary.ts`](../packages/core/src/object-page/error-summary.ts):
  `getErrorSummary` builds the error summary shown in the save bar, so errors in sections out of view are named in
  view.
- [`packages/core/src/list-report/ListReportFrame.tsx`](../packages/core/src/list-report/ListReportFrame.tsx): the
  count pill of the List Report, and the selection count that names the selected rows hidden by the filters
  ("1,234 selected (2 hidden by filters)").
- See also [#758](https://github.com/Utumno1984/formrail/issues/758) (unsaved-changes marker in the anchor bar,
  with a stable accessible name).

### Related rules

- The "Accessibility and tests" domain rule
  ([`CLAUDE.md`](../CLAUDE.md#domain-rules-general-principles-see-docsplanningdesign-system-specmd-1-for-the-details)).
- Specification: dirty-tracking and the Change Summary
  ([§1.4](planning/design-system-spec.md#14-object-page-sectioned-editor-l3--difficulty-high)), the Free/Pro
  segmentation ([§3](planning/design-system-spec.md#3-free-vs-pro-segmentation)).
- Principles [1](#1-spatial-stability) and [7](#7-progressive-disclosure) (see
  [7 vs 4](#precedence-when-principles-conflict)).

## 5. Fast reversibility instead of blocking modals

**Level:** pattern (offered by the library, not imposed)

### Statement

For an action that the consumer declares reversible, perform it at once and offer "Undo". A modal confirmation
remains only for what cannot be undone.

### Why

A confirmation on every action teaches users to click "OK" without reading, and then it no longer protects the
actions that really are irreversible. It also interrupts the flow of work. "Undo" protects after the fact without
asking first. An "Undo" that cannot be honoured is worse than a confirmation, which is why reversibility is
declared by the consumer, who knows the data, and never guessed by the library.

### Mandatory rules

These rules bind a component or a consumer once it uses the pattern (maintainer decision, 2026-11-28).

- **The Toast with an action stays until it is closed.** There is no timer on an action, consistent with WCAG 2.2.1
  Timing Adjustable. This is the current contract of
  [`packages/core/src/toast/ToastProvider.tsx`](../packages/core/src/toast/ToastProvider.tsx): a toast with an
  `action` has no duration by default, and in development an `action` together with a numeric `duration` logs a
  warning.
- **The consumer declares reversibility.** The library never offers an "Undo" it cannot honour, and never decides on
  its own that an action can be undone.
- **"Undo" is reachable** from the keyboard and on touch, and the toast that offers it does not take the focus when it
  appears.
- **The irreversible path still asks for confirmation** (`ConfirmDialog`).
- **Two commit models are possible**, and the choice belongs to the consumer:
  - *deferred commit*: the change is kept on the client and sent only once the undo window closes; "Undo" cancels it
    before anything reaches the server. It is simple to undo, and the consumer decides what happens if the page is
    left before the commit.
  - *immediate commit with compensation*: the change is sent at once, and "Undo" sends a compensating operation
    (restore an archived record, add back the removed rows). It fits soft-delete naturally (spec
    [§1.9](planning/design-system-spec.md#19-soft-delete--archive-and-restore--difficulty-medium)). The compensation
    can fail, and the failure is reported.

### How to verify

- The action toast is still present after the default duration of a plain toast has passed: fake timers in a unit
  test ([`packages/core/src/toast/Toast.test.tsx`](../packages/core/src/toast/Toast.test.tsx)) or a real wait in
  an end-to-end test ([`e2e/toast.spec.ts`](../e2e/toast.spec.ts)).
- A scripted keyboard sequence reaches and activates "Undo", and `document.activeElement` is the same before and
  after the toast appears.
- The irreversible path still opens the confirmation dialog: precedent
  [`e2e/confirm-dialog.spec.ts`](../e2e/confirm-dialog.spec.ts).
- A unit test asserts the development warning for an `action` with a numeric `duration`.

### Allowed exceptions

- An action with side effects that cannot be compensated (a message sent, a payment) counts as irreversible: the
  confirmation stays.
- Since this is a pattern, a consumer may keep a confirmation for a reversible action, for example a rare action
  with a large impact.

### Already implemented in

- [`packages/core/src/toast/ToastProvider.tsx`](../packages/core/src/toast/ToastProvider.tsx): the action toast
  that stays until it is closed, with the development warning on a numeric `duration`.
- [`packages/core/src/confirm-dialog/ConfirmDialog.tsx`](../packages/core/src/confirm-dialog/ConfirmDialog.tsx):
  `ConfirmDialog` for irreversible actions.
- See also [#760](https://github.com/Utumno1984/formrail/issues/760) (consumer-declared Undo for reversible
  actions).

### Related rules

- Specification: soft-delete, archive and restore
  ([§1.9](planning/design-system-spec.md#19-soft-delete--archive-and-restore--difficulty-medium)).
- Principles [6](#6-mouse-keyboard-and-touch-parity) (see [5 vs 6](#precedence-when-principles-conflict)) and
  [8](#8-contextual-actions-and-action-hierarchy) (destructive actions and their placement).

## 6. Mouse, keyboard and touch parity

**Level:** constraint (non-negotiable)

### Statement

Every function is available with a mouse, with a keyboard alone and with touch alone, and the keyboard focus is
always visible and never covered.

### Why

People switch input on the same device (a laptop with a touch screen, a tablet with a keyboard), and many rely on
a single one. An interface that works on hover alone is invisible on touch and unreachable from the keyboard. Parity
is also what WCAG asks for in 2.1.1 Keyboard, 2.4.7 Focus Visible and 2.4.11 Focus Not Obscured (Minimum).

### Mandatory rules

- No function depends on `:hover` alone.
- Every hover affordance (a tooltip, an action revealed on a row, a preview) has an equivalent on focus and on touch.
- Parity does not mean identical behaviour: a long press on touch is fine when a keyboard equivalent exists, and a
  gesture such as dragging a sheet closed is fine when a button does the same.
- The focus is visible and never covered, by a sticky bar, a toast or the on-screen keyboard.
- **The name of an icon-only control is never hover-only.** Where every pointer is precise and can hover, `(hover:
  hover) and (pointer: fine) and (not (any-pointer: coarse))`, an icon-only control has a tooltip that opens on hover
  and on keyboard focus (the standard icons of the next rule excepted). Everywhere else, and by default, the control
  shows its label next to the icon, so a laptop that also has a touch screen shows icon and text. CSS makes the choice
  before the first paint, on the input capability and never on the viewport width. The accessible name is the label in
  both forms. Showing the keyboard shortcut in the tooltip, when there is one, is recommended.
- **Standard icons may stay icon-only on every device, and their tooltip is optional**: their place says what they do.
  The list is closed: close, back, more ("⋯"), search, previous and next, the navigation menu in an application bar,
  the calendar inside a date field, plus and minus inside a number field, and the cross that clears the field it
  sits in, clears the selection next to its count, or removes its entry. They keep their accessible name, and a 44 px
  touch area where the component provides one (the others: planned in [#725](https://github.com/Utumno1984/formrail/issues/725) and
  [#914](https://github.com/Utumno1984/formrail/issues/914)). Every other icon-only command shows its label under the
  rule above, with `labelDisplay="auto"` or as a text button.
- **Always with a visible label, on every device**: the primary action of a block, and an action that has no icon in
  common use.
- **A tooltip that only shows the name** of its control uses `relationship="label"`, so the name is read once.
- **The focus ring** is a 2px line drawn inside the contour of the control, concentric with its radius (8, then 6, then
  4 px as the box nests), written as `outline` only (never a shadow utility; on a pseudo-element only where corners would
  bend a border of the control: a tab, a table cell) and only under
  `:focus-visible` (or `:has(:focus-visible)` for the box that owns the ring of the control inside it). Its colour is
  `--color-rop-focus` (blue-800 by default), which does not follow `--color-rop-primary`: a light primary must not turn the
  ring into a faint line. In forced-colors mode the colour is the system `Highlight`. Every ring comes from
  `internal/focus-ring.ts`; a literal ring, the primary in an outline and a bare `outline: none` are stopped by a static
  guard.
- **The look is a set of values.** Every colour and size of the focus is a token (`--color-rop-focus*`, `--focus-rop-*`):
  a theme changes the look, also at run time, by changing values only.
- **Measures per family.** Light controls and regions: line inside, offset -2px, with 6px corners on a box that has none.
  The item of a menu or of a list, from the keyboard: a fill and a 3px bar at its start, no line. A link: a fill and a 2px
  line under the text. Forced colours draw a line on both. Filled controls: white line
  (`--color-rop-primary-contrast`) at offset -4px (-3px on the extra-small size), clear of the fill. A toggle that is on
  (`pressed`) is such a control, whatever its variant: the line is in the surface colour, at -3px also when `inline`, and in
  forced colours it is `ButtonFace` on a `ButtonText` plate, where `Highlight` could have the lightness of the plate. Transparent and
  icon-only buttons: a line in the colour of their content (`currentColor`), offset -2px, so it follows their label or
  icon. A trigger whose
  selection indicator is a 2px border: 3px clear of it. An invalid field keeps its red line, which thickens from
  1px to 2px on focus (AA by design: 2.4.7 and the 3:1 of 1.4.11 hold on the changed area; 2.4.13 Focus Appearance is not
  targeted). A Checkbox, Radio or Switch with an inline label: one line around box and label, in the focus
  colour also when invalid (its box is red), inside the label; around the track of a Switch, which fills its row, the line keeps the offset +2px and only its end is inside the label. A choice control without a label outside a table cell (a bare checkbox,
  switch or radio) may keep the line outside, offset +2px. In a table, the cell takes priority over a sort button or a single link; a bare checkbox or radio has a 28px box of its own around it, smaller in a low row.
- **Contrast.** The focus token is at least 3:1 on every background it can sit on, whatever the primary (WCAG 1.4.11):
  9.7:1 on the surface, 9.0:1 on the subtle surface, 8.2:1 on the pressed surface, 8.7:1 and 7.8:1 on the selected row
  at rest and hovered (blue primary; the tints follow a custom primary, the ring does not). On the fill of an item or of
  a link, 7.8:1. The white inner ring of a
  filled control is 5.0:1 on the primary, 7.1:1 on its hover and 9.7:1 on its pressed shade, and 5.5:1, 7.8:1 and
  10.6:1 on the error fill and its hover and pressed shades.
- **The line of a disabled control that keeps the focus** (a scoped rule, the one deliberate exception to the 3:1 figure
  above; maintainer decision, 2026-12-03). A disabled control that stays focusable to explain itself (an `aria-disabled`
  Button, with or without `disabledReason`, a row action, a Tab, an Accordion item, an AppShell tile or link) draws its
  focus line in the colour of its content, `--color-rop-disabled-content`: 2.11:1 on the surface, 1.88:1 on a selected
  row, 1.79:1 on `--color-rop-disabled-surface`. The geometry of its family does not change; only the colour does. An
  unavailable item of a menu or a list, highlighted from the keyboard, follows the same rule: its line (whatever width a
  theme gives it) and its bar are the disabled grey, and its fill is the neutral `--color-rop-surface-subtle` of the
  pointer highlight, not the focus tint, so its reason stays readable (5.09:1). Why:
  WCAG 1.4.11 exempts inactive components, the line still shows where the focus is (2.4.7), and a line in the active
  colour would make the control look available. The rule covers disabled controls only: a check that measures the 3:1
  of the line exempts them by name, never by lowering its threshold for everything. In forced-colors mode the line stays
  the system `Highlight`, so the focus is always found.

### How to verify

- A keyboard-only end-to-end test: a scripted Tab, Shift+Tab, Enter, Space, Escape and arrow-key sequence reaches
  and runs every function of the component, and `expectFocusRingVisible` from
  [`e2e/helpers/geometry.ts`](../e2e/helpers/geometry.ts) passes at each stop.
- The focus ring of the standard: `expectFocusRingInside` from the same file, on the element that draws the ring
  (the control, or an explicit `owner`: the table cell, the label of a choice control, a focus slot, a wrapper whose
  `::after` draws a region ring), checks a visible indicator that differs from the unfocused state, a 2px line on every
  side, the ring inside the owner's box (`allowOutset`: 2 for a choice control without a label or a Switch, with a label too, 5 in a table cell), at least 1px from
  everything around it, including the lines drawn by box-shadows and pseudo-elements (2px when outside), and no shift
  on focus. `expectFocusContrastChange` from
  [`e2e/helpers/focus-contrast.ts`](../e2e/helpers/focus-contrast.ts) compares the pixels of the focused and unfocused
  owner: every changed pixel at 3:1 or more, at least the ring's perimeter x 1px, the line along every side; it runs
  in the `visual` job, in `e2e/visual/`. Both are self-tested on the fixtures of
  [`e2e/focus-indicator-helpers.spec.ts`](../e2e/focus-indicator-helpers.spec.ts); stories tagged `visual-focus` and
  `visual-forced-colors` photograph the focused state, also in forced-colors mode.
- A phone device profile with the precondition asserted
  ([`e2e/interaction-affordance-touch.spec.ts`](../e2e/interaction-affordance-touch.spec.ts)): every function is
  reachable with taps.
- An icon-only control outside the list of standard icons, in a desktop project: hover opens a tooltip with its name,
  Tab focus opens it too, and Escape closes it. In a project with a phone device profile, the precondition asserted:
  its label is visible, and a tap opens no tooltip. The accessible name is the same in both. Precedents:
  [`e2e/button-label-display.spec.ts`](../e2e/button-label-display.spec.ts) (also a mouse together with a touch
  screen) and [`e2e/tooltip.spec.ts`](../e2e/tooltip.spec.ts). A standard icon: its accessible name, in both projects.
- Where motion is involved, the same tests run with `reducedMotion: 'reduce'`: the final state appears with no
  transition.
- Precedents: [`e2e/interaction-affordance-touch.spec.ts`](../e2e/interaction-affordance-touch.spec.ts),
  [`e2e/object-page-keyboard-footer.spec.ts`](../e2e/object-page-keyboard-footer.spec.ts),
  [`e2e/tooltip-gating-qa.spec.ts`](../e2e/tooltip-gating-qa.spec.ts).

### Allowed exceptions

None: as a constraint, this principle cannot be waived by a ticket. What varies is the form of the equivalent, not
its existence (a long press and Shift+Space can select the same range). The grey focus line of a disabled control
that keeps the focus is not an exception to the constraint: the line is there, and its colour follows the scoped rule
"The line of a disabled control that keeps the focus" above. A limit of the platform is documented as a
limit, not granted as an exception: for example, a hybrid device whose primary pointer is a mouse may keep a hover
style after a tap, because `hover` and `pointer` describe the primary input only (see the `rop-hover` variant below).
In the same way, a browser that reports no coarse pointer on a device with a touch screen gets the icon-only form.

### Already implemented in

- [`packages/core/src/internal/focus-ring.ts`](../packages/core/src/internal/focus-ring.ts): `FOCUS_RING_INSET`,
  `FOCUS_RING_INSET_ERROR`, `FOCUS_RING_INVALID` (the error colour of the line of an invalid field), `FOCUS_RING_FILLED`, `FOCUS_RING_FILLED_XS`, `FOCUS_RING_CONTENT`, `FOCUS_RING_INSET_CLEAR`, `FOCUS_RING_INSET_DEEP`, `FOCUS_RING_ITEM`, `FOCUS_FILL_LINK`, `FOCUS_RING_OUTSET`, `FOCUS_RING_INSET_WITHIN` and `FOCUS_RING_INVALID_WITHIN` (a box that draws the line of the input inside it), `FOCUS_RING_LABEL`, `FOCUS_RING_LABEL_AFTER` and `FOCUS_RING_LABELLED_BOX` (the label of a Checkbox or Radio, the one of a Switch, and their box), `FOCUS_RING_DISABLED` and `FOCUS_RING_DISABLED_DEEP` (colour only: the grey line of a disabled control that keeps the focus, on the geometry of its family; `FOCUS_RING_ITEM` carries the same rule for an unavailable item, with a grey bar and the neutral fill), one
  full-literal constant per variant, each with `Highlight` in forced-colors; the tokens are in
  [`tokens.css`](../packages/core/src/styles/tokens.css). Guarded by
  [`focus-ring.guard.test.ts`](../packages/core/src/internal/focus-ring.guard.test.ts) and `scripts/pro-style-guard.mjs`.
- [`packages/core/src/styles/tokens.css`](../packages/core/src/styles/tokens.css): the `rop-hover` variant applies
  hover feedback only with a precise pointer that can really hover, so a tap never leaves a stuck hover state.
- [`packages/core/src/tooltip/Tooltip.tsx`](../packages/core/src/tooltip/Tooltip.tsx): the tooltip opens on hover
  and on keyboard focus; left uncontrolled, it never opens at mount.
  `relationship="label"` adds no description, so the name of an icon-only control is read once ([#1118](https://github.com/Utumno1984/formrail/issues/1118)).
- [`packages/core/src/button/Button.tsx`](../packages/core/src/button/Button.tsx): `labelDisplay="auto"` is the rule
  on icon-only controls, with the label in a hint where it is hidden
  ([#1117](https://github.com/Utumno1984/formrail/issues/1117)).
- Known deviation: the inline row actions of the List Report (`rowActionsInline`) are icon-only by the width of the
  container, not by the input, so a wide touch tablet shows icons without a label
  ([#1267](https://github.com/Utumno1984/formrail/issues/1267)).
- [`packages/core/src/internal/modal.tsx`](../packages/core/src/internal/modal.tsx): the Sheet close button is a
  44 × 44 px touch target under a coarse pointer.

### Related rules

- Specification: fields with forced, locked or disabled states are not interactive from the keyboard either
  ([§1.4](planning/design-system-spec.md#14-object-page-sectioned-editor-l3--difficulty-high)); focus return and
  state-controlled overlays
  ([§1.6](planning/design-system-spec.md#16-overlay-primitives-dialog-selectcombobox-popover-tooltip-sheet--difficulty-high)).
- The Overlays and Motion domain rules of the contributor guide
  ([`CLAUDE.md`](../CLAUDE.md#domain-rules-general-principles-see-docsplanningdesign-system-specmd-1-for-the-details)).
- Principle [10](#10-mobile-selection-input-and-overlays) (touch targets and gestures below 768 px).

## 7. Progressive disclosure

**Level:** default (a deviation needs a written rationale in the ticket)

### Statement

Containers and navigation show an essential state by default and expand on demand.

### Why

Every option on screen costs attention, even when it is not used. Showing everything at once makes the frequent
path slower for everyone in order to serve a rare path for a few. Hiding is only acceptable when finding the
hidden content is cheap and when hiding the content does not also hide its state
([principle 4](#4-off-screen-state-visibility)).

### Mandatory rules

- Every hidden content has an explicit, labelled trigger with `aria-expanded` and `aria-controls`, and a count where
  it helps ("More filters (3)").
- Closing returns the focus cleanly to the trigger.
- Secondary content is not mounted until it is requested. Keeping it mounted is an opt-in (`keepMounted`) whose cost
  is stated in the documentation of the component.
- An API never forces mounting or showing every secondary option at once.
- Needs that come from the system open the hidden content: an invalid field inside a closed section, a deep link to
  hidden content. Planned in [#783](https://github.com/Utumno1984/formrail/issues/783) for every closed `Collapsible` and `AccordionItem`: today the
  consumer opens the section (see the known limit below).

### How to verify

- The trigger has `aria-expanded="false"`, then `"true"` once opened, and its `aria-controls` points to the id of the
  panel; a closed panel is absent from the DOM.
- A scripted keyboard sequence: Enter or Space opens, the same key closes, and `document.activeElement` is the
  trigger after closing.
- A system-driven opening: after a failed save with an invalid field inside a closed section, the section is open and
  the field has the focus. Today this check fails, because `useFocusFirstInvalidField` does not open a closed panel
  (see "Already implemented in"); it is planned in [#783](https://github.com/Utumno1984/formrail/issues/783).
- Precedents: [`packages/core/src/accordion/Accordion.test.tsx`](../packages/core/src/accordion/Accordion.test.tsx),
  [`e2e/accordion.spec.ts`](../e2e/accordion.spec.ts), [`e2e/menu.spec.ts`](../e2e/menu.spec.ts).

### Allowed exceptions

Each needs a stated reason in the ticket.

- Content shorter than its trigger would be (two lines of help) may stay visible.
- Content that must be found by the browser's in-page search or printed may stay mounted (`keepMounted`), with the
  cost stated.

### Already implemented in

- [`packages/core/src/accordion/Collapsible.tsx`](../packages/core/src/accordion/Collapsible.tsx) and
  [`packages/core/src/accordion/Accordion.tsx`](../packages/core/src/accordion/Accordion.tsx): triggers with
  `aria-expanded` and `aria-controls`, closed panels unmounted after their exit animation.
- [`packages/core/src/menu/Menu.tsx`](../packages/core/src/menu/Menu.tsx): secondary actions behind a labelled
  trigger.
- [`packages/core/src/list-report/ListReportRowActions.tsx`](../packages/core/src/list-report/ListReportRowActions.tsx):
  the overflow menu of the row actions.
- [`packages/core/src/tabs/Tabs.tsx`](../packages/core/src/tabs/Tabs.tsx): inactive panels unmounted, with
  `keepMounted` as an opt-in.
- Known limit: `useFocusFirstInvalidField` does not open a closed `Collapsible` or `Accordion` panel, because the
  field inside it is not in the DOM; the consumer opens the panel before focusing the field (documented on
  `CollapsibleContent` and `AccordionContent`). Opening the closed section on a system need is planned in
  [#783](https://github.com/Utumno1984/formrail/issues/783).
- See also [#787](https://github.com/Utumno1984/formrail/issues/787) (a recipe for progressive disclosure inside
  Card and MessageStrip, composing Collapsible) and [#786](https://github.com/Utumno1984/formrail/issues/786)
  ("More filters (n)" on the desktop filter bar).

### Related rules

- Principles [4](#4-off-screen-state-visibility) (see [7 vs 4](#precedence-when-principles-conflict)) and
  [8](#8-contextual-actions-and-action-hierarchy) (the overflow of actions).
- Specification: focus return on close
  ([§1.6](planning/design-system-spec.md#16-overlay-primitives-dialog-selectcombobox-popover-tooltip-sheet--difficulty-high)).

## 8. Contextual actions and action hierarchy

**Level:** default (a deviation needs a written rationale in the ticket)

### Statement

Actions appear where and when they apply: next to the selection, the state of the record or the focused element.
The visual weight of every element follows its importance for the main task of the screen.

### Why

A toolbar of ten buttons that are always visible, half of them disabled, makes the user read all of them to find
the one that matters, and a disabled button with no explanation is noise that never resolves. A single primary
action tells the user what the screen is for. When secondary information is as loud as the title and the actions,
the eye has no place to start.

A frame of another colour or weight than its content reads as two objects, a box and a text, and a weaker frame makes
an action look like a field or a disabled control. One ink and one stroke make the control one shape, and its weight is
set by one pair of tokens, so the order filled primary > outlined secondary > ghost (text only) holds by construction.

### Mandatory rules

- At most one primary action per block, dialog or step.
- Beyond the visible-action threshold of a block, the remaining actions go into an overflow menu. An action in the
  overflow inherits `onSelect`, `disabled` and `disabledReason` from its descriptor, so it behaves the same from the
  menu as from a button. Today the row actions of the List Report inherit `onSelect` and `disabled`; their
  `disabledReason` is planned in [#775](https://github.com/Utumno1984/formrail/issues/775).
- Every blocked control has a clear, specific and action-oriented reason (`disabledReason`: "Select at least one row
  to export", not "Unavailable"), and stays focusable so the reason can be read. When the reason would be artificial,
  hiding the action until it applies is preferred to disabling it. A disabled button left as fixed noise (always
  present, never explained) is a defect.
- Destructive actions go into the overflow by default.
- **Footer action order.** In a footer, the primary action sits at the inline end of the row, with the secondary
  actions before it. The visual order matches the DOM order, so the Tab order is predictable (maintainer decision,
  2026-11-28).
- **Footer or header of a record page.** The footer (`ObjectPageFooter`) holds the actions that close the work on the
  record: Approve and Reject, Save and Cancel, Submit. The way back is the arrow before the title (`back`
  of `ObjectPageHeader`), never one of the actions; the header's `actions` hold Edit and the other actions on the record. One set at a time: while the record is being edited the footer holds Save
  and Cancel, and the decisions come back afterwards in the same room. At most one primary action across the header and
  the footer. A single light action, such as Edit, does not justify a fixed bar. On a page
  without decisions, when Edit opens another page there is no footer; when Edit changes the record in place, the footer
  is mounted from the start but not visible (`visible={false}`): its room is reserved, so nothing moves when Save and
  Cancel appear. The
  application chooses the place: the library never moves an action by itself. The two sets share the same room, so a
  second press on "Cancel" or "Save" can land on "Reject" or "Approve": a decision that cannot be undone asks for
  confirmation first, as in [principle 5](#5-fast-reversibility-instead-of-blocking-modals).
- **Visual weight follows importance.** Size, position, colour, border and presence in the heading are given in
  proportion to the importance of each element for the main task. Secondary information (metadata, counts,
  timestamps, status details) never competes with the title and with the actions.
- **One ink and one stroke for a light bordered control.** A control drawn on a light background with a visible border
  (an outlined button, an icon-only outlined button, an unchecked toggle pill, a Calendar day drawn with a contour, a
  link drawn as a framed box) uses one colour token for its border, its label and its icons, and a border width that
  matches the optical weight of the label and icon strokes. The pair moves together in every state: rest, hover,
  pressed, outcome and disabled. A state changes the background, or the shared token for all of them; never the border
  alone or the content alone. Filled controls are not concerned: their border is their fill. For the `secondary`
  Button the ink is `--color-rop-control-ink` (the text mixed 80% with the surface, 7.39:1 on the surface), the border
  is `currentColor` and 1px goes with a 400 label (maintainer decision, 2026-12-07); disabled, all of them are
  `--color-rop-disabled-content`.
- **A two-state button says its state once.** A button that turns something on or off has either a fixed label with
  `aria-pressed`, or a label that changes and no `aria-pressed`; never both
  ([WAI-ARIA APG, Button](https://www.w3.org/WAI/ARIA/apg/patterns/button/)). The rule is not about a `Switch` or a
  checkbox, which have a checked state of their own, nor about a button that opens content, which has `aria-expanded`
  ([principle 7](#7-progressive-disclosure)).
- **The icon says what the label says.** With a fixed label the icon shows the current state; with a label that
  changes it shows the action ([state-switch controls](https://www.nngroup.com/articles/state-switch-buttons/)). The
  icons of the two states have the same size and slot.
- **The pressed state does not rely on colour alone** (WCAG 1.4.1) and its fill reaches 3:1 against its surroundings
  ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)): a fill plus a change of icon,
  distinct from the focus state. The fill is the ink, `--color-rop-control-ink`, not the primary, so a toggle never
  looks like the primary action; `primary` and `danger` are not used for toggles.
- **Switch or toggle button.** A `Switch` is for a setting in a form or a list; a two-state command in a header or a
  toolbar is a toggle `Button` (`pressed`).
- A toggle goes next to an `ActionBar`, not among its actions: in its overflow menu it would have to be a
  `menuitemcheckbox`, which is not available yet.

### How to verify

- The number of buttons with the primary variant in each block, dialog or step is at most one.
- A scripted keyboard sequence: Tab reaches the disabled action, which has `aria-disabled="true"`, an accessible
  description equal to its reason, and does nothing on Enter or Space.
- Footer order, at 1280 px in a left-to-right layout: the left edges of the footer buttons increase in DOM order,
  the primary is the last one, and the Tab order equals the DOM order.
- Footer or header, on a record page: no button that approves, rejects, saves, cancels or submits is inside the header,
  and the header and the footer together have at most one primary button. A page whose only action is an Edit that
  opens another page has no footer; one whose Edit works in place has a hidden footer with its room reserved. Entering
  and leaving the edit changes neither the height of the footer nor the position of the content, and the focus is on a
  control that exists after each change. A double click on Cancel or on Save records no decision. Shown by
  `Floorplans/Object Page/Layout`, "Edit Or Approve" and, for a page without decisions, "Long Form".
- An action taken from the overflow menu calls the same handler as the inline button and carries its disabled state
  (`aria-disabled="true"`, as the precedents below check today). Its reason, reachable as the accessible description,
  is planned in [#775](https://github.com/Utumno1984/formrail/issues/775) and checked once it lands.
- Visual weight: in a header, the computed font size of the title is the largest of the header, and no secondary text
  uses the primary colour or a weight above the title's. The weight is also judged first in the cold pass of a review
  (see [Classifying review findings](#classifying-review-findings)).
- One ink and one stroke: [`e2e/control-ink.spec.ts`](../e2e/control-ink.spec.ts) runs `expectOneInkAndStroke` from
  [`e2e/helpers/control-ink.ts`](../e2e/helpers/control-ink.ts) on every entry of `CONTROL_INK_CASES`, at rest, on
  hover, while pressed, focused from the keyboard and disabled, and in forced-colors mode: every drawn border side has
  the colour of the control, of its label and of its icons, and the width that goes with the weight of the label. A
  control joins the check with a cell in the story `Internal/ControlInk` and one entry in the list. The contrast of the
  ink on every background a secondary is drawn on (at least 4.5:1) is pinned in
  [`packages/core/src/styles/tokens.contrast.test.ts`](../packages/core/src/styles/tokens.contrast.test.ts).
- Two-state buttons: press the button twice. Either its accessible name is the same and `aria-pressed` changes, or
  the name changes and there is no `aria-pressed`. The icon changes in the same box, and the fill of the pressed
  button is at least 3:1 on the colour behind it. Precedent:
  [`e2e/button-pressed.spec.ts`](../e2e/button-pressed.spec.ts).
- Automatic checks: development warnings with the `[formrail] design:` prefix (planned in
  [#776](https://github.com/Utumno1984/formrail/issues/776)) and the story guard
  (planned in [#777](https://github.com/Utumno1984/formrail/issues/777)).
- Precedents: [`e2e/confirm-dialog-disabled-reason.spec.ts`](../e2e/confirm-dialog-disabled-reason.spec.ts),
  [`packages/core/src/list-report/ListReportTable.row-actions.test.tsx`](../packages/core/src/list-report/ListReportTable.row-actions.test.tsx),
  [`e2e/list-report-row-actions.spec.ts`](../e2e/list-report-row-actions.spec.ts).

### Allowed exceptions

Each needs a stated reason in the ticket.

- When deleting is the purpose of a dialog, the destructive action is its primary action and is not hidden in an
  overflow.
- A disabled control may stay visible when its presence explains the workflow (the confirm action of a form that is
  not valid yet), provided its reason says what to do.
- One ink and one stroke does not apply to: containers, whose border delimits an area (Card, Divider, panels and
  popups, table cells, the selection bar, the save bar, the FileUpload drop area, MessageStrip, Toast); fields (Input,
  Textarea, NumberInput, Select as a field, Combobox, MultiSelect and its chips, the DatePicker input; maintainer
  decision, 2026-12-05), whose border marks an input area, not a content, and must tell a field apart from an action, so
  it keeps a colour different from its text; selection indicators (the bottom or end bar of a Tab and of an Anchor Bar
  link is a state cue, not a contour); composite tiles (the AppLauncher tile frames an icon, a name and a description
  with their own hierarchy); non-interactive indicators (StatusBadge, Avatar, the List Report count pill); the keyboard
  focus line of principle 6, drawn over or inside the border, which wins (see [8 vs 6](#precedence-when-principles-conflict));
  forced-colors mode, where the system colours apply.

### Already implemented in

- [`packages/core/src/confirm-dialog/ConfirmDialog.tsx`](../packages/core/src/confirm-dialog/ConfirmDialog.tsx):
  `confirmDisabledReason` keeps the confirm button focusable, `aria-disabled` and described by its reason.
- [`packages/core/src/app-shell/types.ts`](../packages/core/src/app-shell/types.ts): `disabledReason` on an app that
  is visible but cannot be opened.
- [`packages/core/src/list-report/ListReportRowActions.tsx`](../packages/core/src/list-report/ListReportRowActions.tsx):
  inline buttons and overflow menu built from the same action descriptors, sharing `onSelect` and `disabled`
  (`aria-disabled`). The `disabledReason` of a row action is planned in [#775](https://github.com/Utumno1984/formrail/issues/775).
- Known deviation: the dialog of `useDirtyGuard`
  ([`packages/core/src/object-page/use-dirty-guard.tsx`](../packages/core/src/object-page/use-dirty-guard.tsx)) puts
  its primary action first. Aligning it with the footer order is planned in
  [#785](https://github.com/Utumno1984/formrail/issues/785).
- See also [#775](https://github.com/Utumno1984/formrail/issues/775) (`disabledReason` on Button, menu items, row
  actions, tabs and accordion items).
- [`packages/core/src/button/Button.tsx`](../packages/core/src/button/Button.tsx): the `secondary` variant draws its
  border in `currentColor` with the `--color-rop-control-ink` label and icons (one ink), and every control built on it
  follows; the AppShell skip link
  ([`packages/core/src/app-shell/app-shell-styles.ts`](../packages/core/src/app-shell/app-shell-styles.ts),
  `skipLinkClass`) is the precedent for the colour of a framed link.
- The same `Button`: `pressed` renders `aria-pressed` and the ink fill, and `pressedIcon` the icon of the pressed
  state ([#1116](https://github.com/Utumno1984/formrail/issues/1116),
  [#1038](https://github.com/Utumno1984/formrail/issues/1038)). In development it warns when the label changes
  together with `pressed`, and when a `primary` or `danger` button has `pressed`.

### Related rules

- Specification: actions in an overflow menu inherit the behaviour of the original component
  ([§1.1](planning/design-system-spec.md#11-list-report-list-with-filters--difficulty-medium-high)); forced and
  locked fields explain themselves through `aria-describedby`
  ([§1.4](planning/design-system-spec.md#14-object-page-sectioned-editor-l3--difficulty-high)); two controls with
  the same name but different effects are told apart by name
  ([§1.7](planning/design-system-spec.md#17-base-primitives-typography-button-icon-scale-input-message-strip--difficulty-low-medium)).
- Principles [5](#5-fast-reversibility-instead-of-blocking-modals) (confirmation or "Undo" for destructive actions),
  [7](#7-progressive-disclosure) and [1](#1-spatial-stability) (see [8 vs 1](#precedence-when-principles-conflict)).

## 9. Multi-step flows (few choices per step)

**Level:** pattern (offered by the library, not imposed)

### Statement

A long task is split into steps that each ask for a few decisions, following Hick's law: the time it takes to
decide grows with the number of choices on offer.

### Why

A long form that mixes every topic makes each decision compete with all the others, and its errors surface far from
their cause. A few choices per step keep each decision quick, let validation speak while the context is still fresh,
and make the remaining effort visible.

### Mandatory rules

These rules bind a component or a consumer once it uses the pattern.

- An explicit "Step X of N", counted on the steps that apply to the current run.
- Steps that do not apply are skipped, not shown disabled.
- Validation per step on "Next": an invalid step does not advance, and the focus goes to its first invalid field.
- Sensible defaults are pre-selected.
- A Review step comes before the final confirmation.
- One primary action per step ([principle 8](#8-contextual-actions-and-action-hierarchy)).

### How to verify

- The step indicator reads "Step X of N", with N equal to the number of steps that apply; after an answer that makes
  a step not apply, N decreases and the step is never shown.
- A scripted keyboard sequence: with an invalid field, "Next" leaves the flow on the same step and
  `document.activeElement` is the first invalid field. Precedents:
  [`e2e/use-focus-first-invalid-field.spec.ts`](../e2e/use-focus-first-invalid-field.spec.ts),
  [`packages/core/src/object-page/use-focus-first-invalid-field.test.tsx`](../packages/core/src/object-page/use-focus-first-invalid-field.test.tsx).
- The Review step lists every value entered, and each step has at most one button with the primary variant.

### Allowed exceptions

- A short task that fits one screen is not split: splitting would add navigation without reducing decisions.
- Since this is a pattern, a consumer may keep a single page for a task that experts repeat many times a day.

### Already implemented in

- No component implements the whole pattern yet; a Wizard floorplan on a Stepper is planned in
  [#782](https://github.com/Utumno1984/formrail/issues/782). Until then, the rules bind a consumer that builds a
  multi-step flow from Formrail primitives.
- [`packages/core/src/object-page/use-focus-first-invalid-field.ts`](../packages/core/src/object-page/use-focus-first-invalid-field.ts):
  `useFocusFirstInvalidField`, the building block for validation per step.

### Related rules

- Principles [8](#8-contextual-actions-and-action-hierarchy) (one primary per step) and
  [7](#7-progressive-disclosure) (show what applies now, the rest later).
- Specification: one validation schema shared between the form and the API call
  ([§1.5](planning/design-system-spec.md#15-data-layer--difficulty-high-it-is-infrastructure-not-ui)).

## 10. Mobile: selection, input and overlays

**Level:** constraint (non-negotiable) below 768 px of viewport width

### Statement

Below 768 px of viewport width, selection, input and overlay controls are built for a thumb and an on-screen
keyboard: choices open in a bottom sheet, the active field stays above the keyboard, the keyboard matches the data,
targets are large enough for a finger, and the panel answers every keystroke. Formrail implements these rules in its
primitives and checks them automatically in its stories and in CI; consuming applications adopt them as a page
standard.

### Why

On a phone, a popover anchored to its field covers the field, collides with the on-screen keyboard and offers
targets that are too small. Safari on iOS zooms the page when a field with text under 16 px gets the focus. A page
that scrolls underneath an open drawer loses the place of the user. Each of these defects is invisible on a desktop
and constant on a phone.

### Mandatory rules

1. **Adaptive overlay.** Below 768 px, Select, Combobox, MultiSelect, DatePicker, multiple filters and complex action
   menus never open as a popover anchored to the field: they switch to a modal bottom sheet, at full height when there
   is a text search. The sheet has a backdrop, a drag-to-close gesture always paired with an explicit close or confirm
   button, and the focus returns where it was on close. Exception: 2-3 options with no search use a segmented control
   or inline radios, with no overlay.
2. **Keyboard-safe viewport.** A drawer, sheet or dialog that contains an input bounds its height to the visible area
   above the on-screen keyboard (`100dvh`, `visualViewport.height`; consumers declare
   `interactive-widget=resizes-content` in the viewport meta). The search field sits in a fixed header at the top of
   the sheet; below it only the list scrolls, with `env(safe-area-inset-bottom)` padding. A focused page input stays
   visible above the keyboard together with its confirm bar.
3. **Contextual keyboard and no iOS zoom.** Numeric and coded fields declare `inputMode` and `enterKeyHint` that match
   the data (`decimal` for amounts and quantities, `numeric` for codes and counts, `search` for filters). Inputs,
   selects and textareas use a font size of at least 16 px on mobile; zoom is never disabled in the viewport meta.
4. **Thumb zone, touch targets and scroll isolation.** Every selectable row in a sheet or in a mobile List Report is at
   least 44 px tall, 48-56 px with two lines of metadata. In full-screen flows and multiple-selection sheets the primary
   confirm action sits in a sticky bottom bar above the safe area; cancel or close sits apart, at the top. With a
   drawer open, the page underneath does not scroll (`overscroll-behavior: contain` and a body scroll lock).
5. **Immediate feedback in the drawer.** A Combobox or a filterable Select in a drawer shows recent or frequent options
   before typing, from a consumer-supplied prop (`suggestedOptions`); the library stores no history. Typing is never
   blocked by the search. Loading, no results (with a quick reset of the filter) and error are always explicit.

### How to verify

- Automatic checks on every public story at 375 × 667 with touch emulation, planned in
  [#777](https://github.com/Utumno1984/formrail/issues/777): `mobile-anchored-overlay` (a visible listbox, menu or
  calendar grid outside a sheet, rule 1), `mobile-input-font-size` (a text control under 16 px, rule 3),
  `numeric-input-mode` (a numeric field without a matching `inputmode`, rule 3) and `touch-row-height` (an option, menu
  item or selectable row under 44 px with a coarse pointer, rule 4).
- Measurable checks for a component test, at 375 px with a phone device profile and the precondition asserted with
  `matchMedia`: the bottom of the open sheet is at or above `visualViewport.height` (rule 2); the computed `font-size`
  of every text control is at least 16 px (rule 3); every selectable row is at least 44 px tall by
  `getBoundingClientRect` (rule 4); the scroll position of the page is unchanged after scrolling inside the open
  sheet (rule 4); after closing, `document.activeElement` is the trigger (rule 1).
- Precedents: [`e2e/sheet.spec.ts`](../e2e/sheet.spec.ts) (a simulated `visualViewport`: the active field and the
  actions stay above the keyboard), [`e2e/mobile-input.spec.ts`](../e2e/mobile-input.spec.ts) (16 px control text
  below 768 px and on a coarse pointer, and the List Report search with `type="search"` and `enterkeyhint="search"`;
  `inputMode` on numeric fields is not covered there yet).

### Allowed exceptions

- The exception stated in rule 1: 2-3 options with no search use a segmented control or inline radios, with no overlay.
- Apart from it, none below 768 px: this principle is a constraint. At 768 px and above it does not apply, and the
  other principles do.

### Already implemented in

Each rule lists the issues that implement it; an entry moves from "planned" to "implemented" as each one lands.

- Rule 1, adaptive overlay: planned in [#751](https://github.com/Utumno1984/formrail/issues/751),
  [#764](https://github.com/Utumno1984/formrail/issues/764), [#802](https://github.com/Utumno1984/formrail/issues/802),
  [#803](https://github.com/Utumno1984/formrail/issues/803), [#804](https://github.com/Utumno1984/formrail/issues/804),
  [#805](https://github.com/Utumno1984/formrail/issues/805) and [#806](https://github.com/Utumno1984/formrail/issues/806);
  its exception, the segmented control, in [#807](https://github.com/Utumno1984/formrail/issues/807).
- Rule 2, keyboard-safe viewport: implemented for the Sheet, which follows `visualViewport`
  ([`packages/core/src/sheet/Sheet.tsx`](../packages/core/src/sheet/Sheet.tsx) with
  [`packages/core/src/internal/modal.tsx`](../packages/core/src/internal/modal.tsx)); the rest planned in
  [#615](https://github.com/Utumno1984/formrail/issues/615), [#751](https://github.com/Utumno1984/formrail/issues/751),
  [#766](https://github.com/Utumno1984/formrail/issues/766) and [#683](https://github.com/Utumno1984/formrail/issues/683);
  the viewport meta is documented in [#406](https://github.com/Utumno1984/formrail/issues/406).
- Rule 3, contextual keyboard and no iOS zoom: implemented in [#808](https://github.com/Utumno1984/formrail/issues/808).
  The `--text-rop-control-touch` token and the `text-rop-control-responsive` utility
  ([`packages/core/src/styles/tokens.css`](../packages/core/src/styles/tokens.css)) give text controls 16 px below
  768 px and on a coarse pointer, and `inputMode` and `enterKeyHint` reach the native input of every text control.
- Rule 4, thumb zone, touch targets and scroll isolation: the Sheet already locks the scroll of the page while it is
  open; the rest is planned in [#725](https://github.com/Utumno1984/formrail/issues/725),
  [#767](https://github.com/Utumno1984/formrail/issues/767) and [#751](https://github.com/Utumno1984/formrail/issues/751).
- Rule 5, immediate feedback in the drawer: planned in [#809](https://github.com/Utumno1984/formrail/issues/809).

### Related rules

- Specification: real responsive support and the virtual keyboard
  ([§1.10](planning/design-system-spec.md#110-real-responsive-on-tabletmobile-not-a-blocking-gate--difficulty-medium-high-product-decision)).
- Principle [6](#6-mouse-keyboard-and-touch-parity) (mouse, keyboard and touch parity), which this principle
  specialises for phones and never relaxes. Its rule on the label of an icon-only control follows the input
  capability, so it holds at every width.

## Precedence when principles conflict

The order follows the levels: a constraint wins over a default, and a default wins over a pattern.

`6 > (1, 3, 4, 7, 8) > (2, 5, 9)`

Below 768 px of viewport width, principle 10 is a constraint too and ranks with principle 6:
`(6, 10) > (1, 3, 4, 7, 8) > (2, 5, 9)`.

A conflict between two principles of the same level is resolved in the ticket with a written rationale: which
principle gives way, where, and why. Typical cases and their resolution:

- **1 vs 2: reserved space vs density.** A compaction decided by the viewport or container size, at mount or at a
  breakpoint, is a layout and not a shift. Reserved space on a narrow screen is sized for the narrow layout, never a
  fixed desktop height.
- **1 vs 6: overlap vs focus not obscured.** An overlap that could cover the focused element needs `scroll-padding`
  or reserved space. Focus wins.
- **1 vs 6: adaptive label vs stability.** The form of an adaptive label (icon alone, or icon and text) depends on the
  input capability: it is a layout and not a shift, also when a touch screen or a mouse is connected while the page is
  open.
- **3 vs 2: truncation affordance vs density.** Compacting columns or controls keeps the truncation affordance: a
  "+N columns" hint, a count on the trigger.
- **4 vs 1: indicator vs stability.** An indicator that appears (a marker, a badge, a count) must not shift its
  neighbours. It has a reserved slot, or it overlaps without covering the focus.
- **5 vs 6: Undo vs parity.** An "Undo" action is reachable from the keyboard and on touch, and it is not on a timer.
- **7 vs 4: disclosure vs state visibility.** A closed block shows the state of what it hides: a collapsed section
  shows its error count or its unsaved-changes marker on its trigger, and "More filters (n)" counts the active filters
  it hides. Hiding content never hides its state.
- **8 vs 6: border vs focus line.** On a light bordered control the keyboard focus line of principle 6 is drawn over or
  inside its border, in the focus colour: with a 1px border, the 2px line at offset -2px covers the border and 1px
  inside it. The focus line is not part of the ink and may differ from it; the border keeps the ink underneath.
- **8 vs 1: contextual actions vs stability.** Actions that appear with a selection or a state take a reserved slot or
  overlap, or take their room from the end of a scrolling area, like the selection bar; they never push the content
  they act on.
- **10 vs 1: keyboard-safe sheet vs stability.** When the on-screen keyboard opens, the sheet the user is typing in
  shrinks to the visible area. That is the interacted element adapting, not a shift: its header with the search and
  its confirm bar stay anchored, and only the list area changes height.

## Classifying review findings

Every UI finding of a design or code review is reported in one line as **Severity** · **Area** · **Context**
(maintainer decision, 2026-11-28).

- **Severity.**
  - `blocking`: the change does not merge until the finding is fixed.
  - `improvement`: the finding gets a ticket of its own.
  - `cosmetic`: no ticket of its own; cosmetic findings are collected in one cumulative polish ticket.
- **Area.** One of:
  - `progressive-disclosure` ([principle 7](#7-progressive-disclosure));
  - `contextual-actions` (principles [8](#8-contextual-actions-and-action-hierarchy) and
    [5](#5-fast-reversibility-instead-of-blocking-modals): how an action is offered, confirmed or undone);
  - `hick-law` ([principle 9](#9-multi-step-flows-few-choices-per-step));
  - `layout-density` (principles [1](#1-spatial-stability), [2](#2-adaptive-density-and-control-hierarchy) and
    [10](#10-mobile-selection-input-and-overlays));
  - `affordance-hierarchy` (principles [3](#3-overflow-and-truncation-affordance),
    [4](#4-off-screen-state-visibility) and the visual weight rule of [8](#8-contextual-actions-and-action-hierarchy));
  - `accessibility` ([principle 6](#6-mouse-keyboard-and-touch-parity) and WCAG).
- **Context.** The viewport (for example 375 × 667 with a phone device profile), the state of the view (for example
  two rows selected and a filter active) and the impact on the user.

Example: `blocking` · `contextual-actions` · 375 × 667, phone device profile, two rows selected: "Export" is disabled
with no reason, and the user cannot tell that it works on one row at a time.

A review starts with a cold pass on the whole screen, judging the visual weight of its elements before any targeted
check or measurement. Only findings with a real value for use are reported. A `blocking` finding in code that the
change under review does not touch becomes a high-priority ticket instead of blocking an unrelated change.
