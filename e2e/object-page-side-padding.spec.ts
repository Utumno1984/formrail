import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #791: from 640px the page has 1.5rem at each side, of which 0.5rem come from the grid track of the scroller (see
// `scrollerClass`). That must not show in any layout an application puts the page in: a parent that sizes the page by
// its content, the application's own utilities in a later layer, children that are not plain boxes.
const STORY = 'floorplans-object-page-layout--playground';
const SCROLLER = '[data-object-page-scroller]';

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await gotoStory(page, STORY, 'sectionCount:8');
}
/** Waits for the layout and the observers, then reads the boxes, relative to the start edge of the scroller. */
const boxes = (page: Page) =>
  page.locator(SCROLLER).evaluate(async (el) => {
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const left = el.getBoundingClientRect().left;
    const box = (target: Element) => {
      const rect = target.getBoundingClientRect();
      return { start: rect.left - left, end: left + el.clientWidth - rect.right };
    };
    el.scrollLeft = 50;
    return {
      page: el.parentElement!.parentElement!.getBoundingClientRect().width,
      width: el.clientWidth,
      header: box(el.querySelector(':scope > :has(h1)')!),
      sections: Array.from(el.querySelectorAll('section'), box),
      sideways: el.scrollLeft,
    };
  });
/** A box of a known width at the end of the first section, wider than everything else in the page. */
const addWide = (page: Page, px: number) =>
  page.locator(SCROLLER).evaluate((el, width) => {
    const wide = document.createElement('div');
    wide.style.cssText = `width:${width}px;height:20px`;
    el.querySelector('section')!.append(wide);
  }, px);
const expectWhole = (got: Awaited<ReturnType<typeof boxes>>, side = 24) => {
  expect(got.header, 'the header spans the scroller').toEqual({ start: 0, end: 0 });
  for (const section of got.sections) expect(section).toEqual({ start: side, end: side });
  expect(got.sideways, 'nothing scrolls sideways').toBe(0);
};

test.describe('Object Page: the side padding in the layouts of an application (#791)', () => {
  for (const [name, css] of [
    ['a flex row', 'display:flex'],
    ['a grid that does not stretch it', 'display:grid;justify-items:start'],
    ['a flex column that centres it', 'display:flex;flex-direction:column;align-items:center'],
  ] as const) {
    test(`in ${name} the page is as wide as its content and its padding @engines`, async ({ page }) => {
      await open(page, 1000);
      await page.locator(SCROLLER).evaluate((el, style) => (el.parentElement!.parentElement!.parentElement!.style.cssText += `;${style}`), css);
      await addWide(page, 800);
      const got = await boxes(page);
      expect(got.page).toBe(848);
      expectWhole(got);
    });
  }

  test('in a flex child with no minimum width of its own, wide content scrolls inside the page, which does not grow @engines', async ({ page }) => {
    await open(page, 1000);
    await page.locator(SCROLLER).evaluate((el) => {
      const root = el.parentElement!.parentElement!;
      const parent = root.parentElement!;
      const main = document.createElement('main');
      main.style.flex = '1 1 0%';
      parent.style.display = 'flex';
      root.before(main);
      main.append(root);
    });
    const before = (await boxes(page)).page;
    // A child of the application, with no minimum width set, that holds a wide table.
    await page.locator(SCROLLER).evaluate((el) => {
      const child = document.createElement('div');
      child.innerHTML = '<div style="overflow-x:auto"><div style="width:1500px;height:20px"></div></div>';
      el.append(child);
    });
    const got = await boxes(page);
    expect(got.page).toBe(before);
    expect(got.page).toBeLessThanOrEqual(1000);
    expectWhole(got);
  });

  // An application on Tailwind that imports `styles.css` first: its own copies of these classes come later and win.
  for (const [width, side] of [
    [700, 24],
    [600, 16],
  ] as const) {
    test(`with the utilities of the application in a later layer, ${width}px: same boxes @engines`, async ({ page }) => {
      await open(page, width);
      expectWhole(await boxes(page), side);
      await page.addStyleTag({
        content: `@layer rop-e2e-app {
          .grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)) }
          .flex-1 { flex: 1 }
          .px-4 { padding-inline: 1rem }
          @media (width >= 40rem) { .sm\\:px-6 { padding-inline: 1.5rem } }
        }`,
      });
      expectWhole(await boxes(page), side);
    });
  }

  test('sections in an element without a box (a form with `display: contents`), and bare text, take the whole width @engines', async ({ page }) => {
    await open(page, 700);
    const text = await page.locator(SCROLLER).evaluate((el) => {
      const form = document.createElement('form');
      form.style.display = 'contents';
      const sections = Array.from(el.querySelectorAll('section'));
      sections[0]!.before(form);
      form.append(...sections);
      const bare = document.createTextNode('Loading the record');
      el.append(bare);
      const range = document.createRange();
      range.selectNode(bare);
      return { start: range.getBoundingClientRect().left - el.getBoundingClientRect().left, lines: range.getClientRects().length };
    });
    expect(text).toEqual({ start: 24, lines: 1 });
    expectWhole(await boxes(page));
  });
});
