import { forwardRef, memo, type ReactElement, type Ref } from 'react';
import { useProgressiveRows } from './list-report-progressive-rows';
import { ListReportTableRow } from './ListReportTableRow';
import { Filler, pendingRows, type ListReportTableLabels } from './ListReportTableStates';
import { ListReportTableShell, type ListReportTableBodyContext, type ListReportTableProps } from './ListReportTableShell';

export type { ListReportTableLabels } from './ListReportTableStates';
export type { ListReportTableProps, ListReportTableStatus } from './ListReportTableShell';

function bodyRow<Row>(ctx: ListReportTableBodyContext<Row>, row: Row) {
  return (
    <ListReportTableRow
      key={ctx.table.getRowId(row)}
      table={ctx.table}
      row={row}
      selectable={ctx.selectable}
      labels={ctx.labels}
      rowActions={ctx.rowActions}
      rowActionsInline={ctx.rowActionsInline}
    />
  );
}

/**
 * The body of `progressiveRows`: the first rows of `table.rows`, then the place of the others (`pendingRows`), which
 * arrive over the next frames. It holds the count, so a frame renders this component and its new rows (the spacer is
 * an element of it, the `Filler` its sibling), never the head nor a row already mounted (memoized).
 */
function ProgressiveBodyImpl<Row>({ ctx }: { ctx: ListReportTableBodyContext<Row> }) {
  const { rows } = ctx.table;
  const { shown, spacerRef } = useProgressiveRows(rows);
  const pending = rows.length - shown;
  return (
    <>
      {(pending > 0 ? rows.slice(0, shown) : rows).map((row) => bodyRow(ctx, row))}
      {pending > 0 ? pendingRows(ctx.columnCount, pending, spacerRef) : null}
    </>
  );
}

/**
 * Two body contexts with the same values for the progressive body. The Shell builds a new context, and new `labels`, on
 * every render: the labels are compared one by one (every key is always there, the defaults under the overrides), all
 * but `resultCount` (a new function on every render, read by the Shell only). `minRows` is not compared: the `Filler`
 * that reads it is outside this body. `selectable` (`table.selection.enabled`) follows `table`, and `columnCount`
 * follows `table` and `rowActions`.
 */
function sameBodyContext<Row>(a: ListReportTableBodyContext<Row>, b: ListReportTableBodyContext<Row>): boolean {
  if (a.table !== b.table || a.rowActions !== b.rowActions || a.rowActionsInline !== b.rowActionsInline) {
    return false;
  }
  return (Object.keys(b.labels) as (keyof ListReportTableLabels)[]).every((key) => key === 'resultCount' || a.labels[key] === b.labels[key]);
}

/**
 * A render of the table that changes nothing of its body (a state of the frame around it, a timer) renders neither the
 * body nor its spacer: the components a mount renders do not depend on when such a render falls between its frames.
 */
const ProgressiveBody = /* @__PURE__ */ memo(ProgressiveBodyImpl, (prev, next) => sameBodyContext(prev.ctx, next.ctx)) as <Row>(props: {
  ctx: ListReportTableBodyContext<Row>;
}) => ReactElement;

function ListReportTableImpl<Row>(props: ListReportTableProps<Row>, ref: Ref<HTMLDivElement>) {
  const { progressiveRows = true, ...shellProps } = props;
  return (
    <ListReportTableShell
      {...shellProps}
      ref={ref}
      renderBody={(ctx) =>
        progressiveRows ? (
          <>
            <ProgressiveBody ctx={ctx} />
            <Filler columnCount={ctx.columnCount} rows={ctx.minRows - ctx.table.rows.length} />
          </>
        ) : (
          <>
            {ctx.table.rows.map((row) => bodyRow(ctx, row))}
            <Filler columnCount={ctx.columnCount} rows={ctx.minRows - ctx.table.rows.length} />
          </>
        )
      }
    />
  );
}

// Implementation: `ListReportTableShell` (with the Head/Row/`renderCell`/`tableSize` building blocks) and a
// `renderBody` that renders every result row (`ListReportTableRow`) plus a `Filler`; with `progressiveRows`, the first
// rows, a spacer (`pendingRows`) for the others and the frames that mount them (`useProgressiveRows`).
/**
 * The List Report table: a native `<table>` that renders the state of `useListReport`.
 *
 * - Widths are declared (`<colgroup>` + `table-layout: fixed`): a long cell never widens its
 *   column. The table has a `min-width` (sum of `width`/`minWidth`, default `minWidth` 120px) and
 *   scrolls inside its own container; the page does not overflow.
 * - Sortable headers are buttons inside `<th aria-sort>`; the sort logic stays in the hook.
 * - Text cells (a string/number from `cell`, or `String(accessor(row))`) are truncated with
 *   `TruncatedText` unless the column sets `truncate: false`. A `cell` that returns a React node is
 *   placed in a `min-width: 0; overflow: hidden` wrapper; its layout (and its height) is the
 *   consumer's responsibility. `null`/`undefined` give an empty cell.
 * - Rows are memoized: a render of the parent does not re-evaluate `cell` or `accessor` for a row whose
 *   object, `columns`, selected state, selection label and id are unchanged. A cell that reads anything
 *   else, or a row mutated in place, keeps what is on screen: see `ListReportColumn.cell` for what to do.
 * - One scroller: the container (`forwardRef`) scrolls both ways and the header sticks to its top.
 *   Size it with the parent (flex) or with `maxHeight`. It is a tab stop so the keyboard can scroll.
 * - Columns hidden sideways: while the table is wider than its container, a translucent shade is drawn
 *   on each inline edge past which columns are hidden (at the end at first, at both ends in the middle,
 *   at the start at the end; mirrored in rtl, from `dir` or from the `direction` property, also when it
 *   changes after the mount), above the sticky header and below every overlay. It takes no click and
 *   is hidden from assistive technology; with row actions the end one is drawn before their sticky
 *   column. The state is also on the container, as a styling hook:
 *   `data-rop-overflow-start` / `data-rop-overflow-end` (present or absent), measured on the client only
 *   (never on the server) and updated on scroll, on resize and when a `dir` attribute changes on the
 *   container or on an ancestor (a direction changed by the `direction` property alone is picked up at
 *   the next scroll or resize). Within 1px an edge counts as in view. Browsers without `color-mix()`
 *   (Safari 16.0 and 16.1) draw the same shade from a fallback.
 *   The shades are laid out in the container's content box: a `padding` given to the container moves
 *   them inwards by that padding (keep the container without padding, pad its parent instead).
 * - Every row has the height of `--rop-list-report-row-height`.
 * - The rows of a table of more than 30 arrive over a few frames (`progressiveRows`, on by default): see "Rows that
 *   arrive in a few frames" below.
 * - States: `status="loading"` shows `loadingRowCount` skeleton rows (or keeps the rows it has),
 *   `"error"` replaces the body with an error strip, and a `ready` table without visible rows says
 *   whether there is no data at all or no result for the current filters. The header, the column
 *   widths and a body of at least `loadingRowCount` rows are the same in every state. A polite live
 *   region, always mounted, announces each change of state (never the first render).
 *
 * - Selection (`useListReport({ selectable: true })`): a leading column, not one of `columns`, as wide as a
 *   row is tall, with a tri-state "select all results" checkbox in the header (over the current results
 *   only; disabled with none) and one checkbox per row named `labels.selectRow(getRowLabel(row))`. A
 *   selected row has `data-selected` and a tinted background. There is no `aria-selected` on the rows (not
 *   allowed in a native table): the checkbox carries the state. A click elsewhere in the row does nothing,
 *   so cells can hold their own links and buttons. Selecting announces nothing beyond the checkbox itself.
 *   Without `selectable` the DOM is the same as before.
 * - Row actions (`rowActions`): a trailing column, not one of `columns`, as wide as a row is tall and
 *   sticky at the inline end of the scroller (it stays in view while a narrow table scrolls sideways),
 *   with a visually hidden header (`labels.rowActionsColumn`) and, in every row that has actions, a "…"
 *   button named `labels.rowActions(getRowLabel(row))` that opens a `Menu`. Each action's `onSelect`
 *   receives `{ returnFocusRef }` (the trigger) for a dialog it opens. With `rowActions` every row is
 *   given an opaque surface background. Without it the DOM is the same as before.
 *   With `rowActionsInline={n}` the first `n` actions with an `icon` are inline icon buttons when the
 *   scroll container is at least 40rem wide (a container query: both forms are in the DOM, one is
 *   displayed), and the column widens by `n` icon slots; below 40rem they are back in the "…" menu.
 *
 * An accessible name is required: `aria-label`, `aria-labelledby` or a (visually hidden) `caption`.
 *
 * ## Rows that arrive in a few frames
 *
 * A table of more than 30 rows mounts the first 30 in the first commit, plus the ones needed to fill the view before
 * the first paint, then one block per animation frame, in the order of `table.rows`: 30 rows, then each block twice the
 * one before (30, 60, 120, 240…; 200 rows: 3 frames, 1,000 rows: 6). Up to 30 rows, every row is in the first commit.
 * It is not virtualisation: no row is ever removed, and a complete table is the table of `progressiveRows={false}`.
 *
 * - **The spacer.** While rows are pending, the body ends with one row, `<tr aria-hidden="true" data-rop-pending>`,
 *   as tall as the pending rows, and the scroll container carries `data-rop-rows-pending`: the table and its scrollbar
 *   have their final size from the first frame. The spacer follows the row-height token,
 *   `--rop-list-report-row-height`: rows taller than the token (a cell that wraps, `truncate: false`) give a shorter
 *   spacer, and the scrollbar shrinks a little as they arrive.
 * - **What mounts every row at once.** Any key (not a modifier alone: Tab, Ctrl+F, Cmd+F and F3 reach every row), any
 *   scroll (wheel, keys, scrollbar, touch, `scrollTop`, a restored position), a print, the page being hidden, and a
 *   change of `table.rows` (a sort, a search, a filter, new rows). A hidden page, or no `requestAnimationFrame`, mounts
 *   every row in the first commit. "Select all results", the counts and the announcements cover every result from the
 *   first frame.
 * - **Server rendering.** The HTML of the server has the first 30 rows and the spacer, until the hydration: without
 *   JavaScript, or while it loads, the other rows are not in the page. They mount after the hydration, over the next
 *   frames.
 * - **Find in page from the browser menu.** No key reaches the page: the rows not mounted yet are found once they
 *   arrive, a few frames later.
 * - **Printing.** A print from an event handler (a button) has every row. A print started during a React render or
 *   commit (from an effect or a layout effect) prints only the rows already mounted. When it runs after the table's
 *   own layout effects (any `useEffect`, or a layout effect of a parent or of a component after the table), the
 *   pending rows are mounted right after, and a development warning says so once per table. A layout effect that runs
 *   before the table's own, in the commit that mounts the table (a component before it, or inside one of its cells),
 *   prints the first rows with no warning, and the others keep arriving over the next frames; in a later commit the
 *   table's listener is in place, and the warning is given. In a print view, pass `progressiveRows={false}`, or print
 *   once `data-rop-rows-pending` is gone.
 * - **Tests.** A test that reads every row right after a render first waits until the scroll container has no
 *   `data-rop-rows-pending`. `scroller` below is that container, the parent of the `<table>`: in Testing Library
 *   `screen.getByRole('table').parentElement`, in Playwright `page.getByRole('table').locator('..')`, or the element of
 *   the table's `ref` (`scrollerRef` on `ListReport`). The attribute is never on the root of `ListReport` (its `ref`, a
 *   `data-testid` given to it): a check that it is absent there always passes. With data that loads (`status="loading"`,
 *   then the rows), the attribute is not there yet while the table loads: wait for your first data row first (Testing
 *   Library `findByText`, Playwright `toBeVisible` on its text), then for the attribute to go:
 *   - Testing Library: `await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'))`, with
 *     `scroller` found once before the wait (a role query walks the whole table on every check). jsdom renders rich
 *     rows slowly: give `waitFor` a `timeout` above its default second for a few hundred rows;
 *   - Playwright: `await expect(scroller).not.toHaveAttribute('data-rop-rows-pending')`;
 *   - with fake timers the frames advance with the fake clock (Vitest and Jest fake `requestAnimationFrame`): Jest's
 *     `waitFor` advances it by itself; with Vitest, advance it one frame at a time
 *     (`act(() => vi.advanceTimersToNextFrame())`), then read the rows.
 *
 *   Or pass `progressiveRows={false}` to have every row in the first commit, as before.
 */
export const ListReportTable = /* @__PURE__ */ forwardRef(ListReportTableImpl) as <Row>(
  props: ListReportTableProps<Row> & {
    /** The table's scroll container (the focusable `<div>` around the `<table>`). */
    ref?: Ref<HTMLDivElement>;
  },
) => ReactElement | null;
