# @formrail/core

React components and hooks for the **List Report** (filterable, sortable, selectable lists) and
**Object Page** (sectioned editor with anchor bar, sticky save bar and unsaved-changes guard)
interaction patterns, plus the primitives they are built from (`Button`, `Field`, `Input`, `Select`,
`Combobox`, `DatePicker`, `Dialog`, `Sheet`, `Tabs`, `Toast`...). Accessibility, keyboard support and
layout stability (no jumps between loading, empty and loaded states) are tested, not assumed.

This package is the free, MIT-licensed tier of the
[Formrail](https://github.com/Utumno1984/formrail) project — see its
[**Free and Pro**](https://github.com/Utumno1984/formrail#free-and-pro) section for what is in this
tier today versus the commercially-licensed `@formrail/pro`. It is an independent
implementation of generic, publicly known UI patterns.

**[Live demo and documentation (Storybook)](https://formrail.dev/storybook/)**

## Install

```bash
npm install @formrail/core
```

Peer dependencies: `react` and `react-dom` (18 or 19). `tailwindcss` is an optional peer dependency:
it is only used by mode (b) of [Styles](#styles), which requires 4.0.9 or later.

## Quick start

```tsx
// once, at the root of your app (see "Styles" below for the Tailwind v4 alternative)
import '@formrail/core/styles.css';

import { Button, Field, Input } from '@formrail/core';

export function SupplierForm() {
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <Field label="Supplier name" name="supplier" help="As shown on the invoice." required>
        <Input defaultValue="Acme Ltd" />
      </Field>
      <Button type="submit" variant="primary">
        Save
      </Button>
    </form>
  );
}
```

`Field` wires the label, help text, error and required state to the control (real `aria-describedby`,
`aria-invalid`, `aria-required`). For whole pages see the
[List Report](https://formrail.dev/storybook/?path=/docs/floorplans-list-report--docs)
(`ListReport`, `useListReport`) and
[Object Page](https://formrail.dev/storybook/?path=/docs/floorplans-object-page-layout--docs)
(`ObjectPage`, `useObjectPageForm`, `useDirtyGuard`) documentation pages.

## Images

`Avatar` requests its image only when it is near the viewport (`loading="lazy"`); pass
`loading="eager"` for one that is always in the first viewport, such as the signed-in user in a header.
Images you render yourself, for example in table cells, should use `loading="lazy"` too, with a fixed
width and height so that nothing moves when they arrive.
The photo shows, on screen and in print, only once it has loaded; otherwise the initials do. With the
default lazy loading a printout therefore has the photos already loaded and the initials for the others.
In a view that will be printed use `loading="eager"`: the request starts when the avatar mounts, and the
photo prints if it has arrived before the print starts.

## Browser support

Everything a component needs to work uses only web platform features that are
[Baseline Widely available](https://web.dev/baseline), that is supported in all major browsers for
at least two and a half years. Newer features are used only as progressive enhancements, behind
`@supports` or a feature detect: without them a component behaves the same, with less motion or polish.

## License

[MIT](./LICENSE) © Daniele Ingusci

## Styles

The package ships design tokens (CSS variables in the `rop` namespace) and the utilities its
components use. There are **two alternative ways** to get them. Pick one.

### (a) Compiled stylesheet: any app

```ts
// once, at the root of your app
import '@formrail/core/styles.css';
```

`styles.css` contains no reset (no preflight, no rule on `html`, `body`, `*`, `button`...) and
every utility lives in a CSS `@layer`, so your own un-layered CSS always wins. It only contains
the utilities the library itself uses.

The layers are namespaced (`rop.theme`, `rop.utilities`) so they never merge with, nor reorder, the
layers of your app (`reset`, `base`, `components`, `utilities`...). Trade-off, accepted: the
library utilities are not part of your own `utilities` layer, so their precedence relative to your
layered CSS follows the order in which the layers first appear (import `styles.css` first and
your layers win; last and the library wins). Un-layered CSS always wins.

`Button` and `Checkbox` draw their states (hover, pressed, open, disabled, unavailable, read-only,
invalid, forced colours) with a few component classes (`rop-btn*`, `rop-checkbox*`), in the same
`rop.utilities` layer and with the same selectors as the utilities they replace. A `className`
that overrides what a component sets as a plain utility (the padding, height, colours, border,
radius and weight of a `Button`, the box size of a `Checkbox`) replaces the default, in any layer
order. A `className` with a state variant that the component also sets (for example
`aria-disabled:cursor-wait` or `disabled:bg-*` on a `Button`) wins through the cascade only:
un-layered, or in a layer after `rop.utilities` (`styles.css` imported first), it wins; in a layer
before `rop.utilities` (`styles.css` imported last), the state of the library wins, as for any
other layered CSS. In mode (b) it wins.

The keyboard focus line works the same way. It is a component class (`rop-focus-*`, same layer,
same selectors) on `Button`, `Checkbox`, `Radio`, `Switch`, the text fields, `Select`,
`Combobox`, `NumberInput`, `Calendar`, `Toast`, the body of `Dialog` and `Sheet`, `Tabs`,
`Collapsible`, `Breadcrumb`, the app shell (`AppShell`, `AppLauncher`, `AppSwitcher`), the `Menu`
triggers, the List Report (container, sort buttons, filter pills) and the Object Page (titles,
footer). A `className` focus override (`focus-visible:outline-*`, `focus-visible:outline-offset-*`
and the like) on any of them follows the same layer order: it wins un-layered, in a layer after
`rop.utilities` and in mode (b), and loses in a layer before `rop.utilities`. In forced colours
the colour of the line stays the system `Highlight` whatever the override (it is `!important`
there), while an offset, a radius or `outline-none` still apply.

One exception to the namespacing: Tailwind v4 itself always emits a layer called `properties`
(`@layer properties`) for its internal `--tw-*` custom-property defaults. Its name is not under
our control, so `rop.*` cannot promise it away; what the library guarantees (and a test enforces)
is that it contains only inert `--tw-*` defaults (today: border style, line height, font weight)
and never the long list that `shadow-*`, `ring-*`, `translate-*` etc. would add. Components such as
`Button` therefore draw their focus indicator with a plain `outline`, not with those utilities.

### (b) Tailwind v4 project: tokens + sources

```css
@import 'tailwindcss';
@import '@formrail/core/theme.css';
/* path of the package's dist, relative to this CSS file */
@source '../node_modules/@formrail/core/dist';
```

**Requires `tailwindcss` 4.0.9 or later.** Tailwind 4.0.0 to 4.0.8 compile `theme.css` without any
error, but they write the derived colors as a bare `var(--color-rop-primary-hover)`, which has no
value: the hover, pressed and read-only shades disappear, and a primary `Button` in hover shows white
text on a transparent background.

The optional peer range is `<4.0.0 || >=4.0.9`. npm treats a conflict on it as an error, not as a
warning, so with Tailwind 4.0.0 to 4.0.8 installed `npm install` stops with `ERESOLVE`, in mode (a)
as well: update Tailwind. Without Tailwind, or with Tailwind 3, the install goes through. Tailwind 3
can only use mode (a), because `theme.css` needs Tailwind v4.

In mode (b) the library utilities are generated by your own Tailwind build, into your own
`utilities` layer. They do not use the `rop.*` layers of (a), which is why the two modes must not
be mixed.

Do **not** also import `styles.css`: loading both duplicates the utilities and is unsupported
(it does not crash, but the output is redundant and the cascade order is not guaranteed).

`theme.css` only declares variables in the `rop` namespace (`--color-rop-*`, `--text-rop-*`,
`--font-rop-*`, `--radius-rop-*`, `--z-index-rop-*`, `--container-rop-*`, `--motion-rop-*`, `--animate-rop-*`, `--space-rop-*`, `--focus-rop-*`); it never redefines Tailwind defaults. You
can use `text-rop-body`, `font-rop-mono`, `z-rop-modal`, `bg-rop-primary`... in your own markup.

### Tokens

| Group | Names |
|---|---|
| Colors | `text`, `text-muted`, `surface`, `surface-subtle`, `border`, `primary`, `primary-contrast`, `focus`, `focus-item`, `focus-link` (the keyboard focus, see below), `info`, `success`, `warning`, `error` |
| Derived colors (see below) | `primary-hover`, `primary-active`, `primary-text`, `primary-text-hover`, `primary-text-active`, `primary-subtle`, `primary-subtle-hover`, `primary-muted`, `error-hover`, `error-active`, `surface-pressed`, `focus-link-text`, `readonly-surface`, `readonly-indicator`, `control-ink` |
| Disabled | `--color-rop-disabled-content` (`#a7b4c2`: the text, icons, border, indicator and focus line of a disabled control; 2.11:1 on `surface`, 1.95:1 on `surface-subtle`, 1.88:1 on a selected row, 1.79:1 on `disabled-surface`, lighter than `border` and darker than `border-subtle`) and `--color-rop-disabled-surface` (`#e9edf1`: the fill of a disabled filled control and of a disabled field, 1.18:1 on `surface`). Base tokens, never derived from `primary`, so a brand colour does not tint them; override them like any colour, and every disabled control of the subtree follows, its focus line included. A disabled control is drawn in these greys, never at a reduced opacity (WCAG 1.4.3 and 1.4.11 exempt inactive components) |
| Control ink | `--color-rop-control-ink`: the one colour of the border (`currentColor`), label and icons of a light bordered control, the `secondary` Button and the controls built on it (design principle 8). Derived: `--color-rop-text` mixed 80% with `--color-rop-surface` (about `#4a5765`), so a theme that redefines them is followed; 7.39:1 on `surface`, 6.83:1 on `surface-subtle` (hover), 6.25:1 on `surface-pressed`, 6.60:1 on a selected row and 5.92:1 on its hover. The 1px border goes with a 400 label. A consumer text colour on a `secondary` Button recolours its border too; a consumer border colour class wins over it |
| Keyboard focus | `--color-rop-focus` (the line and the bar: blue-800 by default, independent of `primary`), `--focus-rop-width` (the line, 2px), `--focus-rop-radius` (its corners on what has none, 6px); on the item of a menu or of a list `--color-rop-focus-item` (fill: the primary mixed with `--color-rop-surface`, so a dark surface of yours gives a dark fill), `--focus-rop-item-bar` (3px) and `--focus-rop-item-line` (0px); on a link `--color-rop-focus-link` (fill, mixed the same way), `--color-rop-focus-link-text` and `--focus-rop-link-underline` (2px). Two sets of values ready to copy, a band or a line alone, are on the Theming page of the Storybook |
| Type scale (size + line height) | `caption`, `body`, `label`, `title-sm`, `title-md`, `title-lg` |
| Control text size | `--text-rop-control` (0.875rem, fine pointer from 768 px up), `--text-rop-control-touch` (1rem, below 768 px and on a coarse pointer at any width: iOS Safari zooms a focused field under 16 px), used by the `text-rop-control-responsive` utility on every text control. The line height is the fixed `--text-rop-control--line-height` (1.25rem), so the control height never changes. Redefine either token like any other: with `@theme` (mode b) or with un-layered CSS on `:root` (mode a); neither is redefined under a media query by the library, so your value wins on every screen. A laptop whose primary pointer is fine and whose touch screen is secondary (`any-pointer: coarse`) keeps 14 px, the same limit as `rop-hover` |
| Families | `font-rop-sans`, `font-rop-mono` (system stacks, no web font; the mono stack ends with `monospace`) |
| z-index | `sticky` < `overlay` (backdrop) < `modal` < `popover` < `tooltip` |
| Motion | `--motion-rop-feedback-*` (a value that changed), `--motion-rop-overlay-duration` / `-easing` (`Dialog` / `Sheet` enter and exit, 160 ms). With `prefers-reduced-motion: reduce` there is no animation at all. The keyframes (`rop-*`) ship in `styles.css` / `theme.css`; without them the panel simply appears and disappears at once. The `--animate-rop-*` shorthands are resolved on `:root`: a duration or an easing redeclared on a wrapper does not reach them, override those on `:root` |
| Form rhythm | Under a `Field`'s control its messages come in this order: state reason, help, error (the error line is reserved, last). `--space-rop-field-message-offset` (0.25rem): from the control to its first message, or to the reserved error line. `--space-rop-field-message-gap` (0.125rem): between two messages of the same field. `--space-rop-field-gap` (1.5rem): from the last message, or the reserved error line, to the next field. The step between two fields with no message is 44px (4 + 16 + 24); override offset and gap together to keep it. The `Field` carries the field gap, so stack Fields with no gap of your own; the last child of its container takes none (`:last-child`), the container's padding closes it. A Field you wrap alone in your own element is that element's last child: give the wrapper `mb-[var(--space-rop-field-gap)] last:mb-0`, or a `row-gap` of `var(--space-rop-field-gap)` on the container of the wrappers. `reserveMessageSpace={false}` takes neither the reserved line nor the distance. No utility is generated for them |
| Container query thresholds | `--container-rop-description-list` (24rem): the `DescriptionList` width from which `layout="auto"` is inline |

Tokens are plain CSS variables: override them in your own CSS for theming. **Exception: the
container query thresholds.** A container query condition cannot use `var()`, so Tailwind writes
the token's value into the compiled CSS: redefine `--container-rop-description-list` in the
`@theme` of your own Tailwind build (mode b, `theme.css`); overriding the variable at runtime or on
top of the precompiled `styles.css` (mode a) has no effect. Or force the layout with the `layout`
prop.

The derived colors are not fixed values: they are computed from a base color **on the element that
uses them**. `theme.css` declares them in a `@theme reference` block, so nothing is emitted on
`:root` and each utility is compiled as `var(<token>, <formula>)`: the formula and its base are
resolved on the element, and the token name, unset by default, wins over the formula when you set
it. This section is the contract; the comment above that block in `theme.css` only describes the
mechanism.

| Derived | Default |
|---|---|
| `primary-hover` / `primary-active` | `color-mix(in srgb, var(--color-rop-primary) 80%, black)` / `62%` |
| `primary-text` | `var(--color-rop-primary)` (text and icons in the primary colour: links, the active navigation item, ghost buttons) |
| `primary-text-hover` / `primary-text-active` | `primary-hover` / `primary-active` when set, else `primary-text` mixed with black at `80%` / `62%` |
| `primary-subtle` / `primary-subtle-hover` / `primary-muted` | `color-mix(in srgb, var(--color-rop-primary) 8%, white)` / `16%` / `50%` (row selection fill at rest and on hover / press; count-flash border) |
| `error-hover` / `error-active` | `color-mix(in srgb, var(--color-rop-error) 80%, black)` / `62%` |
| `surface-pressed` | `color-mix(in srgb, var(--color-rop-surface-subtle) 96%, black)` |
| `focus-link-text` | `var(--color-rop-focus)` |
| `readonly-surface` | `var(--color-rop-surface-subtle)` |
| `readonly-indicator` | `var(--color-rop-text-muted)` |

- **Override a base color at any scope** (`:root`, or a class on one part of the page): the hover,
  pressed and read-only shades inside it follow. Portaled content (`Select`, `Combobox`, `DatePicker`,
  `Menu`, `Dialog`, `Sheet`, `Tooltip`, `Toast`) renders outside your wrapper, so it takes the theme of
  `:root` / `body`, for base colors as well.
- **Override a derived token at any scope** only if you want a different shade:
  `.my-theme { --color-rop-primary-hover: #123456; }` wins over the computed one. Like any custom
  property it is inherited: a nested theme clears it with `--color-rop-primary-hover: initial`.
- **A light brand colour** (a yellow, an orange) fills the primary commands but cannot be read as text. Give
  the fill its contrast colour and the text a dark shade: the contrast on the primary fill, and the text on
  your surfaces, at least 4.5:1 (WCAG 1.4.3):

  ```css
  .my-theme {
    --color-rop-primary: #ffe08a;
    --color-rop-primary-contrast: #1a1a1a;
    --color-rop-primary-text: #6b4e00;
  }
  ```

  Hover and pressed text are mixed from `primary-text`. **If the theme also sets a light `primary-hover` or
  `primary-active`** (for the fill), the text follows it: set `primary-text-hover` / `primary-text-active` too.
  The mix is with black, so on a dark surface set a light `primary-text` and both of its states.
  **Limit:** `primary-contrast` is also drawn on the `error` fills (the `danger` Button, the invalid selected
  day of a `Calendar`, the marks of an invalid checked Checkbox or Switch), so check a dark contrast there
  too: `#1a1a1a` on the default `error` is below 4.5:1 (3.14:1 at rest, 2.24 on hover, 1.64 pressed). No
  other `error` colour solves it: none reaches 4.5:1 both under `#1a1a1a` and as error text on white.
- **Do not read a derived token with a bare `var()`**: the name is an optional override, unset by
  default, so `var(--color-rop-primary-hover)` resolves to nothing. To use the shade in your own CSS,
  keep the override and the formula together, **on the element**:

  ```css
  .my-link:hover {
    color: var(--color-rop-primary-hover, color-mix(in srgb, var(--color-rop-primary) 80%, black));
  }
  ```

  In Tailwind mode (b) use the utility (`bg-rop-primary-hover`) or `--theme(--color-rop-primary-hover)`,
  which compiles to the same thing (`--theme(... inline)` gives the bare formula, which ignores an
  override).
- **Do not declare that formula on `:root`** in your own variable: it is computed there and inherited
  as a finished colour, so a base color redeclared on a wrapper would not reach it.
- **An alias of a derived token needs a value**: with `primary-hover` unset,
  `--color-rop-primary-active: var(--color-rop-primary-hover)` is ignored in silence and the computed
  shade stays. Write the color, or the full recipe above.
- **With an opacity modifier** (`bg-rop-primary-hover/50`), browsers without `color-mix(in oklab)`
  get Tailwind's fallback, which keeps the alpha but ignores an override of the derived token.

One more limit at wrapper scope. `--color-rop-blue-600` does not move `--color-rop-primary`: the
primary is resolved on `:root`, redeclare it directly.

## `cn()`

```ts
import { cn } from '@formrail/core';

cn('px-2', 'px-4'); // 'px-4'
cn('z-rop-modal', 'z-rop-popover'); // 'z-rop-popover'
cn('text-rop-body', 'text-rop-error'); // both kept: a size and a color
cn('hover:px-2', cond && 'hover:px-4', { 'font-rop-mono': isCode }); // clsx syntax
```

`cn()` merges conflicting Tailwind classes (last one wins) and knows the library tokens: the
list is read from the same `tokens.css` that produces `theme.css`, so it cannot drift.
