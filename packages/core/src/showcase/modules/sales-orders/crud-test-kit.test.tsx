import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { accessibleMatching, actionsOf, findToast, gate, listReady, renderCrud, rowOf, selectBoxOf, shownNumbers, setupCrudTests, store, toastRegions } from './crud-test-kit';

// #963: the kit's scoped helpers stand for whole-page role queries that are too slow on the 200-row list. They must
// keep the answers of the queries they replace: compared here, once, with the list shown and with a modal dialog that
// takes the list out of the accessibility tree.
setupCrudTests();

const byRole = () => screen.queryAllByRole('button', { name: /^Actions for / }).map((b) => b.getAttribute('aria-label')!.slice('Actions for '.length));

describe('the CRUD test kit (#963)', () => {
  it('shownNumbers and accessibleMatching give what the role queries give, also under a modal dialog; a row is found by its number', async () => {
    const { promise, release } = gate();
    renderCrud({ saveDelayMs: promise });
    const before = await listReady();
    expect(before).toHaveLength(200);
    expect(before).toEqual(byRole());
    expect(accessibleMatching('table tr')).toEqual(screen.getAllByRole('row'));

    const [, target] = before;
    expect(rowOf(target!).tagName).toBe('TR');
    expect(within(rowOf(target!)).getByRole('link').textContent).toBe(target);
    expect(actionsOf(target!)).toBe(screen.getByRole('button', { name: `Actions for ${target}` }));
    expect(selectBoxOf(target!)).toBe(screen.getByRole('checkbox', { name: `Select ${target}` }));
    expect(() => rowOf('SO-NONE')).toThrow('No row shows SO-NONE');

    // The modal confirmation hides the list from the accessibility tree: no row is "shown" to a role query.
    await userEvent.click(actionsOf(target!));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: `Delete sales order ${target}?` });
    await waitFor(() => expect(byRole()).toEqual([]));
    expect(shownNumbers()).toEqual([]);
    expect(accessibleMatching('table tr')).toEqual(screen.queryAllByRole('row'));

    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete sales order' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(shownNumbers()).toEqual(byRole());
    expect(shownNumbers()).toEqual(before.filter((n) => n !== target));

    // The toast is found in the toasts' regions, which hold it and nothing of the page.
    await act(async () => release());
    const toast = await findToast(`Sales order ${target} deleted`);
    expect(toastRegions().contains(toast)).toBe(true);
    expect(toastRegions().contains(screen.getByRole('table'))).toBe(false);
    // A text of the page outside the toasts (a row's number, its link) is not a toast.
    await expect(findToast(before[0]!)).rejects.toThrow();
    await waitFor(() => expect(store().snapshot().some((o) => o.number === target)).toBe(false));
  }, 30_000);
});
