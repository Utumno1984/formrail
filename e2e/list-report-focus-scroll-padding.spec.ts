import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// Shift+Tab upwards through the selection checkboxes must never leave the focused one, or its focus ring,
// behind the sticky header.
const BASE = 'pro-floorplans-virtual-list-report';
// Shift+Tab presses per starting offset; the first one is the case under test, the others keep scrolling upwards.
const STEPS = 3;
// How far below the header's bottom edge the first Shift+Tab target sits when the keys start: a target
// just under the header is inside the scrollport, so only the scroll padding makes the browser scroll.
const OFFSETS = [1, 3, 5];

interface Probe {
  box: boolean;
  boxTop: number;
  ringTop: number;
  headerBottom: number;
}

function probeFocused(page: Page): Promise<Probe | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    // The sticky element is the header cell, not the `thead` (which scrolls away with the rows).
    const header = el?.closest('table')?.querySelector('thead th');
    if (!el || !header || el.tagName !== 'INPUT' || !el.closest('tbody')) return null;
    const style = getComputedStyle(el);
    const boxTop = el.getBoundingClientRect().top;
    const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    return { box: true, boxTop, ringTop: boxTop - ring, headerBottom: header.getBoundingClientRect().bottom };
  });
}

/**
 * Resolves once the scroller's `scrollTop` and the focused element's top are the same after two
 * consecutive animation frames. WebKit scrolls an element focused from the keyboard into view in a task
 * of its own after the focus change, not inside the key press, and animation frames can run before that
 * task (up to three were logged): a read taken as soon as `keyboard.press` resolves, or inside an
 * animation frame callback, can land before the scroll (#961). So each sample is taken in a task posted
 * from the frame callback, which runs after the tasks queued before it. A focus left under the header
 * for good is still under it here, and the one-shot probe that follows still fails.
 */
function focusSettled(scroller: Locator): Promise<void> {
  return scroller.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        let previous: string | null = null;
        const sample = () => {
          const now = `${el.scrollTop} ${document.activeElement?.getBoundingClientRect().top}`;
          if (now === previous) resolve();
          else {
            previous = now;
            requestAnimationFrame(afterFrame);
          }
        };
        const afterFrame = () => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            channel.port1.close();
            sample();
          };
          channel.port2.postMessage(null);
        };
        requestAnimationFrame(afterFrame);
      }),
  );
}

/** Label of the first row checkbox whose top is within one row of the header's bottom edge, or null. */
function firstRowBoxLabel(scroller: Locator): Promise<string | null> {
  return scroller.evaluate((el) => {
    const header = el.querySelector('thead th')!.getBoundingClientRect().bottom;
    const boxes = [...el.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')];
    const first = boxes.find((b) => b.getBoundingClientRect().top >= header - 0.5);
    return first && first.getBoundingClientRect().top - header < 60 ? first.getAttribute('aria-label') : null;
  });
}

for (const [name, story] of [
  ['Free List Report', `${BASE}--free-reference`],
  ['virtualized List Report', `${BASE}--default-no-play`],
] as const) {
  test(`${name}: the checkbox with the focus and its ring stay below the sticky header on Shift+Tab @engines`, async ({
    page,
  }, testInfo) => {
    const browserName = testInfo.project.name;
    await gotoStory(page, story);
    const table = page.getByRole('table', { name: 'Invoices' });
    const scroller = table.locator('..');
    await expect(table.getByRole('checkbox', { name: 'Select INV-000003' })).toBeVisible();

    for (const offset of OFFSETS) {
      await scroller.evaluate((el) => {
        el.scrollTop = 1000;
      });
      // The virtualized rows are mounted a commit after the scroll event: wait for a row at the header edge.
      await expect.poll(() => firstRowBoxLabel(scroller)).not.toBeNull();
      // Place the first Shift+Tab target `offset` px below the header's bottom edge; focus the row after it.
      const start = await scroller.evaluate((el, offsetPx) => {
        const header = el.querySelector('thead th')!.getBoundingClientRect().bottom;
        const boxes = [...el.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')];
        const i = boxes.findIndex((b) => b.getBoundingClientRect().top >= header - 0.5);
        el.scrollTop += boxes[i]!.getBoundingClientRect().top - header - offsetPx;
        return boxes[i + 1]!.getAttribute('aria-label');
      }, offset);
      await table.getByRole('checkbox', { name: start! }).focus();
      for (let i = 0; i < STEPS; i++) {
        await page.keyboard.press('Shift+Tab');
        await focusSettled(scroller);
        const probe = await probeFocused(page);
        const where = `offset ${offset}px, step ${i + 1}`;
        expect(probe, `${where}: a row checkbox has the focus`).not.toBeNull();
        expect(probe!.boxTop, `${where}: checkbox below the header`).toBeGreaterThanOrEqual(probe!.headerBottom - 0.5);
        // Firefox scrolls a focused element into view only when it is entirely hidden, so it leaves a box
        // that is partly clear of the header (and its ring under it) where it is: the ring is asserted
        // in the engines that scroll as soon as any part is hidden.
        if (browserName === 'chromium') {
          expect(probe!.ringTop, `${where}: focus ring below the header`).toBeGreaterThanOrEqual(
            probe!.headerBottom - 0.5,
          );
        }
      }
    }
  });
}

// The line of a link alone in a cell is around its cell, the one of a checkbox is a box around it: both are taller than
// the control the browser scrolls into view.
for (const height of ['44px', '2rem', '24px']) {
  test(`rows of ${height}: the focus line of a cell's link, and the one around a checkbox, stay below the sticky header on Shift+Tab`, async ({
    page,
  }) => {
    await gotoStory(page, 'floorplans-list-report--row-actions-inline-wide');
    const scroller = page.locator('[tabindex="0"]:has(> table)');
    await expect(scroller.locator('tbody input').first()).toBeVisible();
    for (const selector of ['td:nth-child(2) a', 'input[type="checkbox"]']) {
      // The row whose control is 1px below the header; the keys start from the next stop.
      await scroller.evaluate(
        (el, { height, selector }) => {
          (el as HTMLElement).style.setProperty('--rop-list-report-row-height', height);
          (el as HTMLElement).style.maxHeight = '200px';
          for (const td of el.querySelectorAll('tbody td:nth-child(2)')) {
            const div = document.createElement('div');
            div.append(Object.assign(document.createElement('a'), { href: '#', textContent: 'Open' }));
            td.replaceChildren(div);
          }
          el.scrollTop = 60;
          const bottom = el.querySelector('thead th')!.getBoundingClientRect().bottom;
          const rows = [...el.querySelectorAll('tbody tr')].filter((tr) => tr.querySelector(selector));
          const i = rows.findIndex((tr) => tr.querySelector(selector)!.getBoundingClientRect().top >= bottom);
          const control = rows[i]!.querySelector<HTMLElement>(selector)!;
          el.scrollTop += control.getBoundingClientRect().top - bottom - 1;
          control.setAttribute('data-expected', '');
          const stops = [...el.querySelectorAll<HTMLElement>('tbody input, tbody a, tbody button')];
          stops[stops.indexOf(control) + 1]!.focus({ preventScroll: true });
        },
        { height, selector },
      );
      await page.keyboard.press('Shift+Tab');
      await focusSettled(scroller);
      const control = scroller.locator('[data-expected]');
      await expect(control).toBeFocused();
      const [line, header] = await control.evaluate((el) => {
        const style = getComputedStyle(el);
        const cell = el.closest('td')!;
        const own = style.outlineStyle !== 'none';
        const top = own
          ? el.getBoundingClientRect().top - parseFloat(style.outlineOffset) - parseFloat(style.outlineWidth)
          : cell.getBoundingClientRect().top + parseFloat(getComputedStyle(cell, '::after').top);
        if (own === (el.tagName === 'A')) throw new Error('not the element that draws the line');
        return [top, el.closest('table')!.querySelector('thead th')!.getBoundingClientRect().bottom];
      });
      expect(line, selector).toBeGreaterThanOrEqual(header! - 0.5);
      await control.evaluate((el) => el.removeAttribute('data-expected'));
    }
  });
}
