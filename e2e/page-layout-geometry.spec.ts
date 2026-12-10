import { expect, test, type Page } from '@playwright/test';
import { expectFocusFillVisible } from './helpers/focus-fill';
import { expectFocusRingVisible, expectNoHorizontalOverflow, expectSingleScroller } from './helpers/geometry';
import { expectPlayToPass } from './helpers/story';

// Real-layout measurements of the Page Layout classes on the built Storybook. The unit tests cannot see them (jsdom has
// no layout). Each "without <class>" test removes one class from the live DOM, which is the same change as deleting it
// from page-layout-styles.ts, and expects the measurement to report a problem: the measurement is not vacuous.

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}
interface Snap {
  root: Box;
  crumbs: Box;
  area: Box;
  row: Box;
  title: Box;
  heading: Box;
  actions: Box;
  create: Box;
  info: Box;
  filters: Box;
  body: Box;
  inner: Box;
  footer: Box;
  innerScrollHeight: number;
  innerClientHeight: number;
}

const GAP = 12; // gap-3, the List Report root gap
const AREA_GAP = 8; // gap-2
const BASIS = 192; // basis-48

/** Named elements of the layout: the root children are title area, info, filters, body, footer (every slot filled). */
const PICK = `(root, name) => {
  const area = root.children[0];
  const row = area.children[1];
  const map = {
    root, area, row,
    crumbs: area.children[0],
    title: row.children[0],
    actions: row.children[1],
    info: root.children[1],
    filters: root.children[2],
    body: root.children[3],
    footer: root.children[4],
  };
  return map[name];
}`;

async function snap(page: Page): Promise<Snap> {
  return page.getByTestId('layout').evaluate((root, pickSrc) => {
    const pick = (0, eval)(pickSrc) as (r: Element, n: string) => HTMLElement;
    const box = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const inner = document.querySelector('[data-testid="body"]') as HTMLElement;
    const title = pick(root, 'title');
    return {
      root: box(root),
      crumbs: box(pick(root, 'crumbs')),
      area: box(pick(root, 'area')),
      row: box(pick(root, 'row')),
      title: box(title),
      heading: box(title.firstElementChild!),
      actions: box(pick(root, 'actions')),
      create: box(pick(root, 'actions').lastElementChild!),
      info: box(pick(root, 'info')),
      filters: box(pick(root, 'filters')),
      body: box(pick(root, 'body')),
      inner: box(inner),
      footer: box(pick(root, 'footer')),
      innerScrollHeight: inner.scrollHeight,
      innerClientHeight: inner.clientHeight,
    };
  }, PICK);
}

/** Removes one class from a named element (the mutation). */
async function removeClass(page: Page, name: string, cls: string): Promise<void> {
  await page.getByTestId('layout').evaluate(
    (root, [pickSrc, n, c]) => {
      const pick = (0, eval)(pickSrc as string) as (r: Element, n: string) => HTMLElement;
      const el = pick(root, n as string);
      if (!el.classList.contains(c as string)) throw new Error(`${n} has no class ${c}`);
      el.classList.remove(c as string);
    },
    [PICK, name, cls],
  );
}

/** Puts a 3000px-wide child in the actions: the row has to give way somewhere. */
async function widenActions(page: Page): Promise<void> {
  await page.getByTestId('layout').evaluate((root, src) => {
    const actions = ((0, eval)(src) as (r: Element, n: string) => HTMLElement)(root, 'actions');
    const wide = document.createElement('div');
    wide.style.cssText = 'width:3000px;height:10px;flex:none';
    actions.appendChild(wide);
  }, PICK);
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1;

function rowsProblems(s: Snap): string[] {
  const p: string[] = [];
  const rows = [s.area, s.info, s.filters, s.body, s.footer];
  for (let i = 1; i < rows.length; i++) if (!near(rows[i]!.top - rows[i - 1]!.bottom, GAP)) p.push(`row ${i} gap`);
  if (!near(s.row.top - s.crumbs.bottom, AREA_GAP)) p.push('title area gap');
  if (!near(s.area.top, s.root.top)) p.push('no padding on top');
  if (!near(s.body.left, s.root.left) || !near(s.body.right, s.root.right)) p.push('body not flush');
  return p;
}
function narrowProblems(s: Snap): string[] {
  const p: string[] = [];
  if (!near(s.actions.top - s.title.bottom, AREA_GAP)) p.push('actions not below the title');
  if (!near(s.actions.left, s.title.left)) p.push('actions not at the inline start');
  return p;
}
function wideProblems(s: Snap): string[] {
  const p: string[] = [];
  if (s.actions.top >= s.title.bottom) p.push('actions below the title');
  if (!near(s.actions.right, s.root.right)) p.push('actions not at the inline end');
  if (!near(s.actions.left - s.title.right, 16)) p.push('title does not take the free width');
  if (!near((s.create.top + s.create.bottom) / 2, (s.heading.top + s.heading.bottom) / 2)) p.push('actions not centred on the title');
  return p;
}
function boundedProblems(s: Snap): string[] {
  const p: string[] = [];
  if (!near(s.footer.bottom, s.root.bottom)) p.push('footer not at the bottom of the root');
  if (!near(s.root.height, 448)) p.push('root not the parent height');
  if (!near(s.inner.height, s.body.height)) p.push('body content does not fill the body');
  if (s.body.height < 100) p.push('body collapsed');
  return p;
}
function scrollProblems(s: Snap): string[] {
  return s.innerScrollHeight > s.innerClientHeight ? [] : ['the body does not scroll'];
}


/** Empties the title wrapper: it renders nothing, so `:empty` hides it and only the actions are left in the row. */
async function emptyTitle(page: Page): Promise<void> {
  await page.getByTestId('layout').evaluate((root, src) => {
    ((0, eval)(src) as (r: Element, n: string) => HTMLElement)(root, 'title').replaceChildren();
  }, PICK);
}

/** A title that cannot wrap: one line, cut with an ellipsis, 300 characters wide. */
async function nowrapTitle(page: Page): Promise<void> {
  await page.getByTestId('layout').evaluate((root, src) => {
    const title = ((0, eval)(src) as (r: Element, n: string) => HTMLElement)(root, 'title');
    const heading = title.firstElementChild as HTMLElement;
    heading.textContent = 'A very long title that does not wrap '.repeat(8);
    heading.style.cssText += ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  }, PICK);
}

/**
 * Text zoom at 200%, simulated: the root font size doubles and so does the computed font size of the layout and of every
 * element inside it (the tokens are in px, so the root size alone would not reach them). Only text grows, not the viewport.
 */
async function zoomText(page: Page): Promise<void> {
  await page.getByTestId('layout').evaluate((root) => {
    const els = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))] as HTMLElement[];
    const sizes = els.map((el) => parseFloat(getComputedStyle(el).fontSize));
    els.forEach((el, i) => {
      el.style.fontSize = `${sizes[i]! * 2}px`;
    });
    document.documentElement.style.fontSize = '200%';
  });
}

/** Top and height of every row of the root. */
async function rowBoxes(page: Page): Promise<{ top: number; height: number }[]> {
  return page.getByTestId('layout').evaluate((root) =>
    Array.from(root.children).map((c) => {
      const r = c.getBoundingClientRect();
      return { top: r.top, height: r.height };
    }),
  );
}

// The widths of the ticket: a small phone, a phone, a tablet (wide side of the 640px breakpoint) and a desktop.
for (const width of [320, 375, 768, 1280]) {
  const wide = width >= 640;
  test.describe(`Page Layout geometry at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    const open = async (page: Page, id: string) => expectPlayToPass(page, `floorplans-page-layout--${id}`);

    test('rootFontSize: the root text size is the body token', async ({ page }) => {
      await open(page, 'all-slots');
      const size = await page.getByTestId('layout').evaluate((r) => parseFloat(getComputedStyle(r).fontSize));
      expect(size).toBe(14);
    });

    test('all slots: rows 12px apart, title area gap, body flush, actions placement for the width', async ({ page }) => {
      await open(page, 'all-slots');
      const s = await snap(page);
      expect(rowsProblems(s)).toEqual([]);
      expect(wide ? wideProblems(s) : narrowProblems(s)).toEqual([]);
      await expectNoHorizontalOverflow(page.locator('body'));
    });

    test('a long title with no spaces wraps inside the layout', async ({ page }) => {
      await open(page, 'all-slots');
      await page.getByTestId('layout').evaluate((root) => {
        (root.children[0]!.children[1]!.children[0]!.firstElementChild as HTMLElement).textContent = 'A'.repeat(300);
      });
      const s = await snap(page);
      expect(s.title.right).toBeLessThanOrEqual(s.root.right + 1);
      await expectNoHorizontalOverflow(page.locator('body'));
    });

    test('a control in every slot shows its focus ring, unclipped', async ({ page }) => {
      await open(page, 'all-slots');
      await expectFocusFillVisible(page.getByRole('link', { name: 'Home' }));
      for (const target of [
        page.getByRole('button', { name: 'Create' }),
        page.getByTestId('filters'),
        page.getByRole('link', { name: 'Body link' }),
        page.getByTestId('footer'),
      ]) {
        await expectFocusRingVisible(target);
      }
    });

    test('bounded height: footer at the bottom, body fills the rest and is the only scroller', async ({ page }) => {
      await open(page, 'bounded-height');
      const s = await snap(page);
      expect(boundedProblems(s)).toEqual([]);
      expect(scrollProblems(s)).toEqual([]);
      await expectSingleScroller(page.getByTestId('layout'));
    });

    test('bounded height, body shorter than the parent: the footer stays at the bottom', async ({ page }) => {
      await open(page, 'bounded-height');
      await page.getByTestId('body').evaluate((el) => el.replaceChildren());
      expect(boundedProblems(await snap(page))).toEqual([]);
    });

    test('flow layout: the root takes its content height and the footer ends it', async ({ page }) => {
      await open(page, 'flow-layout');
      const s = await snap(page);
      expect(s.root.height).toBeGreaterThan(200);
      expect(near(s.footer.bottom, s.root.bottom)).toBe(true);
      expect(rowsProblems(s)).toEqual([]);
    });

    test('principle 1: one slot changes its content at the same height and no other row moves', async ({ page }) => {
      await open(page, 'all-slots');
      const before = await rowBoxes(page);
      // The info and the footer slots get another text of the same height (one line each).
      await page.getByTestId('info').evaluate((el) => (el.textContent = '31 reports, last updated yesterday'));
      await page.getByTestId('footer').evaluate((el) => (el.textContent = 'Start of the list'));
      const after = await rowBoxes(page);
      expect(after).toHaveLength(before.length);
      before.forEach((b, i) => {
        expect(near(after[i]!.top, b.top), `row ${i} top`).toBe(true);
        expect(near(after[i]!.height, b.height), `row ${i} height`).toBe(true);
      });
    });

    test('text zoom at 200%: no horizontal overflow with every slot filled', async ({ page }) => {
      await open(page, 'all-slots');
      const before = (await snap(page)).heading.height;
      await zoomText(page);
      // The zoom took effect: the heading is taller.
      expect((await snap(page)).heading.height).toBeGreaterThan(before * 1.5);
      await expectNoHorizontalOverflow(page.locator('body'));
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
      expect(m.s).toBeLessThanOrEqual(m.c);
    });

    // Negative controls: one removed class, the measurement must notice.
    const bounded = (el: string, cls: string, extra: (s: Snap) => string[], shortBody: boolean) =>
      test(`without ${cls} on the ${el} (bounded)`, async ({ page }) => {
        await open(page, 'bounded-height');
        if (shortBody) await page.getByTestId('body').evaluate((e) => e.replaceChildren());
        await removeClass(page, el, cls);
        const s = await snap(page);
        expect([...boundedProblems(s), ...extra(s)].length).toBeGreaterThan(0);
      });
    bounded('body', 'flex-1', () => [], true);
    bounded('body', 'min-h-0', scrollProblems, false);

    // A second child in the body: in a column it stacks under the first, in a row it sits beside it.
    const STACK = async (page: Page) => {
      await page.getByTestId('body').evaluate((inner) => {
        inner.replaceChildren();
        const probe = document.createElement('div');
        probe.setAttribute('data-testid', 'probe');
        probe.style.cssText = 'height:20px;flex:none';
        inner.parentElement!.appendChild(probe);
      });
    };
    const stacked = async (page: Page) => {
      const probe = await page.getByTestId('probe').boundingBox();
      const inner = await page.getByTestId('body').boundingBox();
      return probe!.y >= inner!.y + inner!.height - 1;
    };
    test('body children stack in a column', async ({ page }) => {
      await open(page, 'bounded-height');
      await STACK(page);
      expect(await stacked(page)).toBe(true);
    });
    test('without flex-col on the body (bounded): children sit side by side', async ({ page }) => {
      await open(page, 'bounded-height');
      await STACK(page);
      await removeClass(page, 'body', 'flex-col');
      expect(await stacked(page)).toBe(false);
    });

    const flow = (el: string, cls: string, problems: (s: Snap) => string[]) =>
      test(`without ${cls} on the ${el}`, async ({ page }) => {
        await open(page, 'all-slots');
        await removeClass(page, el, cls);
        expect(problems(await snap(page)).length).toBeGreaterThan(0);
      });
    flow('root', 'gap-3', rowsProblems);
    flow('area', 'gap-2', rowsProblems);

    if (wide) {
      // Actions without a title: the row has one item, which has to sit at the inline end.
      const actionsAtEnd = async (page: Page) => {
        await emptyTitle(page);
        const { actions, root } = await page.getByTestId('layout').evaluate((r, src) => ({
          actions: ((0, eval)(src) as (r: Element, n: string) => HTMLElement)(r, 'actions').getBoundingClientRect().right,
          root: r.getBoundingClientRect().right,
        }), PICK);
        return near(actions, root);
      };
      test('actions without a title sit at the end of the row', async ({ page }) => {
        await open(page, 'all-slots');
        expect(await actionsAtEnd(page)).toBe(true);
      });
      test('without sm:ms-auto on the actions: the actions without a title leave the end of the row', async ({ page }) => {
        await open(page, 'all-slots');
        await removeClass(page, 'actions', 'sm:ms-auto');
        expect(await actionsAtEnd(page)).toBe(false);
      });

      // A title that cannot wrap has to be cut, not to push the actions out of the row.
      const nowrapProblems = async (page: Page) => {
        await nowrapTitle(page);
        const s = await snap(page);
        const p: string[] = [];
        if (!near(s.actions.right, s.root.right)) p.push('actions not at the end');
        if (s.title.right > s.actions.left + 0.5) p.push('title runs under the actions');
        if (s.title.right > s.root.right + 1) p.push('title out of the root');
        const m = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (m > 0) p.push('horizontal scroll');
        return p;
      };
      test('a title that does not wrap is cut inside its box, the actions stay at the end', async ({ page }) => {
        await open(page, 'all-slots');
        expect(await nowrapProblems(page)).toEqual([]);
      });
      test('without min-w-0 on the title: a title that does not wrap pushes the actions out', async ({ page }) => {
        await open(page, 'all-slots');
        await removeClass(page, 'title', 'min-w-0');
        expect((await nowrapProblems(page)).length).toBeGreaterThan(0);
      });

      // The document scrolls, the layout does not (the only scroller is the page).
      const scrollMetrics = (page: Page) =>
        page.getByTestId('layout').evaluate((root) => ({
          pageScroll: document.scrollingElement!.scrollHeight,
          pageClient: document.scrollingElement!.clientHeight,
          rootScroll: root.scrollHeight,
          rootClient: root.clientHeight,
        }));
      test('flow layout: the page scrolls and the root does not scroll inside itself', async ({ page }) => {
        await open(page, 'flow-layout');
        const m = await scrollMetrics(page);
        expect(m.pageScroll).toBeGreaterThan(m.pageClient);
        expect(Math.abs(m.rootScroll - m.rootClient)).toBeLessThanOrEqual(1);
      });
      test('flow layout, control: a short body does not make the page scroll (the measurement is not vacuous)', async ({ page }) => {
        await open(page, 'all-slots');
        const m = await scrollMetrics(page);
        expect(m.pageScroll).toBeLessThanOrEqual(m.pageClient);
      });

      flow('row', 'sm:flex-row', wideProblems);
      flow('row', 'sm:items-center', wideProblems);
      flow('title', 'sm:grow', wideProblems);

      test('actions wider than the row: the title keeps its basis, the actions shrink', async ({ page }) => {
        await open(page, 'all-slots');
        await widenActions(page);
        const s = await snap(page);
        expect(near(s.title.width, BASIS)).toBe(true);
        expect(s.actions.right).toBeLessThanOrEqual(s.root.right + 1);
        expect(s.title.left).toBeCloseTo(s.root.left, 0);
      });

      for (const [el, cls] of [
        ['title', 'sm:basis-48'],
        ['actions', 'min-w-0'],
      ] as const) {
        test(`without ${cls} on the ${el}: wide actions push the title or the row out`, async ({ page }) => {
          await open(page, 'all-slots');
          await widenActions(page);
          await removeClass(page, el, cls);
          const s = await snap(page);
          expect(s.title.width < BASIS - 0.5 || s.actions.right > s.root.right + 1).toBe(true);
        });
      }
    } else {
      flow('row', 'flex-col', narrowProblems);
    }
  });
}
