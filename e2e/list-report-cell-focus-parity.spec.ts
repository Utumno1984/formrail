import { expect, test, type Locator, type Page } from '@playwright/test';
import { keyboardFocus } from './helpers/field-focus';
import { gotoStory } from './helpers/story';

// The focus lines of the List Report cells, read as computed styles (#1112, part 6). The cells carry their focus line as a
// few component classes instead of long utility strings; the look must not change by a pixel. Every value below was
// recorded on `main` before that change, with the same steps: a change of any of them is a change of the look.

const LIST = 'floorplans-list-report--row-actions-inline-wide';
const CUSTOMERS = 'showcase-record-editing--customer-list';

/** The geometry of a focus line: the box's own outline, or that of its `::after`. */
const line = (el: Locator, pseudo?: '::after') =>
  el.evaluate((node, part) => {
    const s = getComputedStyle(node, part);
    const base = {
      outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
      offset: s.outlineOffset,
    };
    if (!part) return base;
    return {
      ...base,
      content: s.content,
      position: s.position,
      inset: `${s.top} ${s.right} ${s.bottom} ${s.left}`,
      size: `${s.width} ${s.height}`,
      radius: s.borderRadius,
      pointerEvents: s.pointerEvents,
      cellPosition: getComputedStyle(node).position,
    };
  }, pseudo);

const cellOf = (el: Locator) => el.locator('xpath=ancestor::*[self::th or self::td][1]');

async function focusLine(page: Page, target: Locator) {
  await keyboardFocus(page, target);
  return {
    cell: await line(cellOf(target), '::after'),
    control: (await line(target)).outline.split(' ')[0],
  };
}

/** A body cell of the customer list whose content is replaced with the consumer's own markup. */
async function consumerCell(page: Page, html: string): Promise<Locator> {
  const cell = page.locator('#storybook-root tbody td:has(> div > a)').first();
  await cell.evaluate((td, markup) => {
    td.firstElementChild!.innerHTML = markup;
    td.setAttribute('data-parity-cell', '');
  }, html);
  return page.locator('[data-parity-cell]');
}

async function readAll(page: Page) {
  const out: Record<string, unknown> = {};
  await gotoStory(page, LIST);
  const sort = page.locator('thead th button').first();
  out.sortButton = await focusLine(page, sort);
  await sort.evaluate((el) => (el as HTMLElement).blur());
  out.sortButtonAtRest = await line(cellOf(sort), '::after');
  const scroller = page.locator('[tabindex="0"]:has(> table)');
  for (const height of ['44px', '2rem', '24px']) {
    await scroller.evaluate((el, value) => el.style.setProperty('--rop-list-report-row-height', value), height);
    for (const selector of ['thead input', 'tbody input']) {
      const box = page.locator(selector).first();
      await keyboardFocus(page, box);
      out[`checkbox ${selector} ${height}`] = {
        box: await line(box),
        cell: (await line(cellOf(box), '::after')).outline.split(' ')[0],
      };
    }
  }

  await gotoStory(page, CUSTOMERS);
  const link = page.locator('tbody a[data-record-id]').first();
  out.link = await focusLine(page, link);
  await link.evaluate((el) => el.setAttribute('data-rop-focus-fill', ''));
  out.filledLink = {
    cell: await line(cellOf(link), '::after'),
    control: await line(link),
  };
  for (const [name, html] of [
    ['two links', '<a href="#a">One</a> <a href="#b">Two</a>'],
    ['a button', '<button type="button">Open</button>'],
    ['a field', '<input aria-label="Quantity" value="3">'],
  ] as const) {
    await gotoStory(page, CUSTOMERS);
    const cell = await consumerCell(page, html);
    const control = cell.locator('a, button, input').first();
    await keyboardFocus(page, control);
    out[`consumer: ${name}`] = {
      cell: (await line(cell, '::after')).outline.split(' ')[0],
      control: await line(control),
    };
  }
  return out;
}

for (const forced of [false, true]) {
  test(`cell focus lines keep their computed geometry${forced ? ', forced colours' : ''}`, async ({ page }) => {
    if (forced) await page.emulateMedia({ forcedColors: 'active' });
    expect(await readAll(page)).toEqual(forced ? FORCED : NORMAL);
  });
}

// Recorded on `main` at 6c44ff1e (Chromium of the e2e image, the default 1280 x 720 viewport).
const NORMAL = {
  sortButton: {
    cell: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '-2px',
      content: '""',
      position: 'absolute',
      inset: '1px 1px 1px 1px',
      size: '148px 44px',
      radius: '6px',
      pointerEvents: 'none',
      cellPosition: 'sticky',
    },
    control: 'none',
  },
  sortButtonAtRest: {
    outline: 'none 3px rgb(29, 45, 62)',
    offset: '0px',
    content: 'none',
    position: 'static',
    inset: 'auto auto auto auto',
    size: 'auto auto',
    radius: '0px',
    pointerEvents: 'auto',
    cellPosition: 'sticky',
  },
  'checkbox thead input 44px': {
    box: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox tbody input 44px': {
    box: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox thead input 2rem': {
    box: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox tbody input 2rem': {
    box: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox thead input 24px': {
    box: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '1px',
    },
    cell: 'none',
  },
  'checkbox tbody input 24px': {
    box: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '1px',
    },
    cell: 'none',
  },
  link: {
    cell: {
      outline: 'solid 2px color(srgb 0.0243137 0.267451 0.508157)',
      offset: '-2px',
      content: '""',
      position: 'absolute',
      inset: '1px 1px 1px 1px',
      size: '128px 44px',
      radius: '6px',
      pointerEvents: 'none',
      cellPosition: 'relative',
    },
    control: 'none',
  },
  filledLink: {
    cell: {
      outline: 'none 3px rgb(29, 45, 62)',
      offset: '0px',
      content: 'none',
      position: 'static',
      inset: 'auto auto auto auto',
      size: 'auto auto',
      radius: '0px',
      pointerEvents: 'auto',
      cellPosition: 'static',
    },
    control: {
      outline: 'auto 1px rgb(16, 16, 16)',
      offset: '-2px',
    },
  },
  'consumer: two links': {
    cell: 'none',
    control: {
      outline: 'auto 1px rgb(16, 16, 16)',
      offset: '1px',
    },
  },
  'consumer: a button': {
    cell: 'none',
    control: {
      outline: 'auto 1px rgb(16, 16, 16)',
      offset: '0px',
    },
  },
  'consumer: a field': {
    cell: 'none',
    control: {
      outline: 'auto 1px rgb(16, 16, 16)',
      offset: '0px',
    },
  },
};

const FORCED = {
  sortButton: {
    cell: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '-2px',
      content: '""',
      position: 'absolute',
      inset: '2px 2px 2px 2px',
      size: '146px 42px',
      radius: '6px',
      pointerEvents: 'none',
      cellPosition: 'sticky',
    },
    control: 'none',
  },
  sortButtonAtRest: {
    outline: 'none 3px rgb(0, 0, 0)',
    offset: '0px',
    content: 'none',
    position: 'static',
    inset: 'auto auto auto auto',
    size: 'auto auto',
    radius: '0px',
    pointerEvents: 'auto',
    cellPosition: 'sticky',
  },
  'checkbox thead input 44px': {
    box: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox tbody input 44px': {
    box: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox thead input 2rem': {
    box: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox tbody input 2rem': {
    box: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '5px',
    },
    cell: 'none',
  },
  'checkbox thead input 24px': {
    box: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '1px',
    },
    cell: 'none',
  },
  'checkbox tbody input 24px': {
    box: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '1px',
    },
    cell: 'none',
  },
  link: {
    cell: {
      outline: 'solid 2px rgba(5, 0, 73, 0.8)',
      offset: '-2px',
      content: '""',
      position: 'absolute',
      inset: '2px 2px 2px 2px',
      size: '126px 42px',
      radius: '6px',
      pointerEvents: 'none',
      cellPosition: 'relative',
    },
    control: 'none',
  },
  filledLink: {
    cell: {
      outline: 'none 3px rgb(0, 0, 0)',
      offset: '0px',
      content: 'none',
      position: 'static',
      inset: 'auto auto auto auto',
      size: 'auto auto',
      radius: '0px',
      pointerEvents: 'auto',
      cellPosition: 'static',
    },
    control: {
      outline: 'auto 1px rgba(5, 0, 73, 0.8)',
      offset: '-2px',
    },
  },
  'consumer: two links': {
    cell: 'none',
    control: {
      outline: 'auto 1px rgba(5, 0, 73, 0.8)',
      offset: '1px',
    },
  },
  'consumer: a button': {
    cell: 'none',
    control: {
      outline: 'auto 1px rgba(5, 0, 73, 0.8)',
      offset: '0px',
    },
  },
  'consumer: a field': {
    cell: 'none',
    control: {
      outline: 'auto 1px rgba(5, 0, 73, 0.8)',
      offset: '0px',
    },
  },
};
