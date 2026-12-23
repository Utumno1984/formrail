import { StrictMode } from 'react';
import { cleanup, isInaccessible, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { SALES_ORDERS_CRUD, type SalesOrderValues } from './sales-orders-module';
import { RecordCrud, type RecordCrudProps } from '../../RecordCrud';
import type { SalesOrderDraft, SalesOrderStore, StoredSalesOrder } from '../../sales-order-store';

// #521: what the three sales order CRUD test files share (creation, deletion, bulk deletion): the jsdom shims, the
// render of the shell on the CRUD module and the gestures. Not a test file: the tests are split in three files so
// that Vitest runs them in parallel workers.
export const EUR_CUSTOMER = 'Hoevenstrand Coatings BV (EUR)';
export const EUR_CUSTOMER_2 = 'Alcorvena Dairy S.A. (EUR)';
export const USD_CUSTOMER = 'Quillenbrook Components Corp. (USD)';

/** Registers the jsdom shims and the per-test setup and cleanup: call it once at the top of each test file. */
export function setupCrudTests(): void {
  beforeAll(() => {
    const proto = Element.prototype as unknown as Record<string, unknown>;
    proto.hasPointerCapture ??= () => false;
    proto.setPointerCapture ??= () => undefined;
    proto.releasePointerCapture ??= () => undefined;
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState(null, '', '/');
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
}


export type Props = Partial<RecordCrudProps<StoredSalesOrder, SalesOrderValues, SalesOrderDraft>>;
export const renderCrud = (props: Props = {}) =>
  render(
    <StrictMode>
      <RecordCrud
        module={SALES_ORDERS_CRUD}
        history="replace"
        listLoadDelayMs={0}
        recordLoadDelayMs={0}
        saveDelayMs={0}
        today="2026-11-09"
        onNavigate={vi.fn()}
        {...props}
      />
    </StrictMode>,
  );

export const store = (): SalesOrderStore => {
  const s = (window as unknown as { __ropShowcaseStore?: SalesOrderStore }).__ropShowcaseStore;
  if (!s) throw new Error('no store');
  return s;
};
// A role query on the whole page tests the role and the name of each of the ~200 buttons of the 200-row list (each one
// matched against every implicit role selector), and a text query reads each of its ~6,500 elements: in jsdom such a
// query takes most of a second, and a `waitFor` repeats it on every DOM change. The helpers below look for a row's
// controls inside that row and for a toast inside the toasts' regions, as Testing Library advises (`within`).
const ACTIONS = 'Actions for ';
// Its types leave out the options its runtime takes (documented in `role-helpers.js`), the ones `queryAllByRole` passes.
const isInaccessibleWith = isInaccessible as (element: Element, options: { isSubtreeInaccessible: (element: Element) => boolean }) => boolean;

/**
 * The elements a CSS selector matches that are in the accessibility tree, in document order: Testing Library's own
 * check (`isInaccessible`), with the per-query cache of ancestors that `queryAllByRole` uses (the rows share them).
 * With a selector that names the role and the name (a native `<button>` named by its `aria-label`, a `<tr>` of a
 * table), the same set as the role query, without computing the role and the name of every other element of the page.
 */
export const accessibleMatching = (selector: string): Element[] => {
  const subtree = new WeakMap<Element, boolean>();
  // Testing Library's `isSubtreeInaccessible`, cached.
  const isSubtreeInaccessible = (el: Element): boolean => {
    let hidden = subtree.get(el);
    if (hidden === undefined) {
      hidden = (el as HTMLElement).hidden === true || el.getAttribute('aria-hidden') === 'true' || getComputedStyle(el).display === 'none';
      subtree.set(el, hidden);
    }
    return hidden;
  };
  return [...document.querySelectorAll(selector)].filter((el) => !isInaccessibleWith(el, { isSubtreeInaccessible }));
};
/** The order numbers of the rows shown, in their order: `queryAllByRole('button', { name: /^Actions for / })`. */
export const shownNumbers = (): string[] =>
  accessibleMatching(`button[aria-label^="${ACTIONS}"]`).map((b) => b.getAttribute('aria-label')!.slice(ACTIONS.length));
/** The table row of an order, found by its record link (the cell the module turns into a link). */
export const rowOf = (number: string): HTMLElement => {
  const link = [...document.querySelectorAll('a[data-record-id]')].find((a) => a.textContent === number);
  const row = link?.closest('tr');
  if (!row) throw new Error(`No row shows ${number}`);
  return row;
};
/** A row's "…" button, by role and name, inside its row. */
export const actionsOf = (number: string): HTMLElement => within(rowOf(number)).getByRole('button', { name: `${ACTIONS}${number}` });
/** A row's checkbox, by role and name, inside its row. */
export const selectBoxOf = (number: string): HTMLInputElement =>
  within(rowOf(number)).getByRole('checkbox', { name: `Select ${number}` }) as HTMLInputElement;
/** The selection bar ("Selection" group of the list, shown while rows are selected): its count and its "Delete selected". */
export const selectionBar = () => within(screen.getByRole('group', { name: /^Selection / }));
/**
 * The toasts' viewport: their polite region and, beside it, their assertive one (the error tone). It lives in the body
 * for the whole life of the shell; `hidden: true` because a modal dialog hides the rest of the page from the
 * accessibility tree, and a text query never looked at that anyway.
 */
export const toastRegions = (): HTMLElement => {
  const polite = screen.getAllByRole('status', { hidden: true }).find((r) => r.nextElementSibling?.getAttribute('role') === 'alert');
  if (!polite?.parentElement) throw new Error('No toast regions');
  return polite.parentElement;
};
/** `findByText` for a toast, inside the toasts' regions. */
export const findToast = (text: string | RegExp): Promise<HTMLElement> => waitFor(() => within(toastRegions()).getByText(text));
export const listReady = async (): Promise<string[]> => {
  let shown: string[] = [];
  // The numbers of the call that passed: no second look at the 200 rows.
  await waitFor(() => {
    shown = shownNumbers();
    expect(shown.length).toBeGreaterThan(5);
  });
  return shown;
};
export const gate = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

export async function openCreation(props: Props = {}) {
  renderCrud(props);
  await listReady();
  await userEvent.click(screen.getByRole('button', { name: 'New sales order' }));
  return screen.findByRole('heading', { level: 1, name: 'New sales order' });
}
export const pick = async (combobox: HTMLElement, name: string) => {
  await userEvent.click(combobox);
  await userEvent.click(await screen.findByRole('option', { name }));
};
export const chooseCustomer = (name = EUR_CUSTOMER) => pick(screen.getByRole('combobox', { name: /Customer/ }), name);
export const addLine = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
  await userEvent.click(await screen.findByRole('combobox', { name: /Line 1 product/ }));
  await userEvent.click((await screen.findAllByRole('option'))[0]!);
};
export const typeInto = async (el: HTMLElement, text: string) => {
  await userEvent.clear(el);
  await userEvent.type(el, text);
};
export const createButton = () => screen.getByRole('button', { name: 'Create' });

/** A valid new order: the EUR customer and one line. */
export async function fillValid() {
  await chooseCustomer();
  await addLine();
  await typeInto(screen.getByRole('textbox', { name: /Line 1 quantity/ }), '3');
  await typeInto(screen.getByRole('textbox', { name: /Line 1 unit price/ }), '10.50');
}
