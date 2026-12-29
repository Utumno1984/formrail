import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #1185, part 2b: the way back before the title, and "Scroll to top" behind the title of the condensed row.
const PHONE = 'internal-objectpageheaderfixtures--phone';
const SCROLLER = '[data-object-page-scroller]';
const END = 1_000_000;
const words = (count: number) => Array.from({ length: count }, () => 'Record+name').join('+');
const BACK = 'back:Back+to+list';

const header = (page: Page) => page.locator(`${SCROLLER} > :first-child`);
const arrow = (page: Page) => page.getByRole('button', { name: 'Back to list' });
const toTop = (page: Page) => page.getByRole('button', { name: 'Scroll to top' });
const twoFrames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const scrollTo = async (page: Page, top: number) => {
  await page.locator(SCROLLER).evaluate((el, y) => (el.scrollTop = y), top);
  await twoFrames(page);
};
const scrollTop = (page: Page) => page.locator(SCROLLER).evaluate((el) => el.scrollTop);
const open = async (page: Page, width: number, height: number, args: string) => {
  await page.setViewportSize({ width, height });
  // The default action of the story has the name of the arrow.
  await gotoStory(page, PHONE, args.includes('actions:') ? args : `actions:edit;${args}`);
};
const condense = async (page: Page) => {
  await scrollTo(page, END);
  await expect(header(page)).toHaveAttribute('data-object-page-condensed', '');
};
const near = (a: number, b: number, by = 1) => expect(Math.abs(a - b), `${a} and ${b}`).toBeLessThanOrEqual(by);

const look = (page: Page) =>
  header(page).evaluate((el) => {
    const title = el.querySelector<HTMLElement>('h1, h2, h3, h4')!;
    const back = el.querySelector<HTMLElement>('.rop-op-header-back');
    const box = (target: Element | null | undefined) => {
      if (!target) return null;
      const { left, right, top, bottom, width, height } = target.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const area = box(back);
    const line = parseFloat(getComputedStyle(title).lineHeight);
    return {
      header: box(el)!,
      title: box(title)!,
      lines: Math.round((title.getBoundingClientRect().height - 8) / line),
      // The middle of the first line of the title (4px of room above it).
      firstLine: title.getBoundingClientRect().top + 4 + line / 2,
      icon: box(back?.querySelector('svg')),
      flip: back && getComputedStyle(back.querySelector('svg')!).transform,
      arrow: area,
      subtitle: box(el.querySelector('[data-object-page-subtitle]')),
      actions: box(el.children[1]),
      // The corners of a 44px square around the middle of the arrow, a pixel inside (a point is rounded to one).
      corners: area
        ? [-1, 1].flatMap((x) =>
            [-1, 1].map((y) => {
              const hit = document.elementFromPoint((area.left + area.right) / 2 + x * 21, (area.top + area.bottom) / 2 + y * 21);
              return !!hit && back!.contains(hit);
            }),
          )
        : [],
    };
  });
const ALL = [true, true, true, true];

test.describe('Object Page: the way back (#1185)', () => {
  for (const [width, level, edge] of [
    [375, 1, 16],
    [375, 3, 16],
    [1280, 1, 24],
    [1280, 2, 24],
    [1280, 3, 24],
  ] as const) {
    test(`${width}px, level ${level}: beside the first line of a long title, 44px to press, no height of its own @engines`, async ({ page }) => {
      const args = `headingLevel:${level};actions:none`;
      await open(page, width, 800, args);
      const { height } = (await look(page)).header;
      for (const css of ['', '*, *::before, *::after { box-sizing: border-box }']) {
        await open(page, width, 800, `${BACK};${args}`);
        if (css) await page.addStyleTag({ content: css });
        await twoFrames(page);
        const short = await look(page);
        near(short.header.height, height, 0.5);
        near(short.arrow!.width, 36, 0.1);
        near(short.icon!.left, edge, 0.5);
        near(short.icon!.width, 20, 0.1);
        expect(short.corners).toEqual(ALL);
        // The text of the title (4px inside its box) and the subtitle start at the same place.
        near(short.title.left + 4, edge + 32, 0.5);
        near(short.subtitle!.left, edge + 32, 0.5);
      }
      await open(page, width, 800, `${BACK};${args};title:${words(20)};subtitle:${words(20)}`);
      const long = await look(page);
      expect(long.lines).toBeGreaterThan(1);
      near((long.arrow!.top + long.arrow!.bottom) / 2, long.firstLine, 0.5);
      near(long.title.left + 4, edge + 32, 0.5);
      expect(long.subtitle!.right).toBeLessThanOrEqual(width - edge + 0.5);
      expect(long.corners).toEqual(ALL);
      // A status that wraps under the title starts where the title does.
      await open(page, width, 800, `${BACK};${args};title:${words(20)};status:!true`);
      const status = (await header(page).locator('.rop-op-header-status').boundingBox())!;
      expect(status.y).toBeGreaterThan((await look(page)).title.bottom - 8);
      near(status.x, edge + 32, 0.5);
    });
  }

  test('right to left: at the other end, and mirrored @engines', async ({ page }) => {
    await open(page, 375, 800, BACK);
    expect((await look(page)).flip).toBe('none');
    await open(page, 375, 800, `${BACK};dir:rtl`);
    const s = await look(page);
    near(s.icon!.right, 375 - 16, 0.5);
    near(s.title.right - 4, 375 - 16 - 32, 0.5);
    expect(s.flip).toBe('matrix(-1, 0, 0, 1, 0, 0)');
    expect(s.corners).toEqual(ALL);
  });

  for (const [width, height, level] of [
    [375, 667, 1],
    [320, 400, 3],
    [1280, 230, 1],
    [1280, 200, 3],
  ] as const) {
    test(`condensed, ${width}x${height}, level ${level}: in view, never covered, also without actions @engines`, async ({ page }) => {
      for (const actions of ['none', 'three']) {
        await open(page, width, height, `headingLevel:${level};${BACK};actions:${actions};title:${words(40)}`);
        await condense(page);
        const s = await look(page);
        expect(s.corners).toEqual(ALL);
        near((s.arrow!.top + s.arrow!.bottom) / 2, (s.title.top + s.title.bottom) / 2);
        expect(s.arrow!.top).toBeGreaterThanOrEqual(0);
      }
    });
  }

  test('from 640px a title with an arrow keeps 20rem beside the actions, or they go under it', async ({ page }) => {
    await open(page, 641, 800, `actions:three;title:${words(12)}`);
    const without = await look(page);
    expect(without.actions!.top).toBeLessThan(without.title.bottom);
    await open(page, 641, 800, `${BACK};actions:three;title:${words(12)}`);
    const s = await look(page);
    expect(s.actions!.top).toBeGreaterThanOrEqual(s.title.bottom - 4);
    await page.setViewportSize({ width: 800, height: 800 });
    await twoFrames(page);
    const wide = await look(page);
    expect(wide.actions!.top).toBeLessThan(wide.title.bottom);
  });

  test('from 640px, condensed: a long status leaves 5rem to the title beside the arrow @engines', async ({ page }) => {
    await open(page, 700, 200, `${BACK};actions:none;status:!true;title:${words(20)}`);
    await header(page).locator('.rop-op-header-status').evaluate((el) => (el.textContent = 'Waiting for approval '.repeat(12)));
    await condense(page);
    const s = await look(page);
    expect(s.title.width - 8).toBeGreaterThanOrEqual(79);
  });

  test('a link: Ctrl opens another tab and the page stays', async ({ page, context }) => {
    await open(page, 1280, 800, `${BACK};href:orders`);
    const link = page.getByRole('link', { name: 'Back to list' });
    const url = page.url();
    const [tab] = await Promise.all([context.waitForEvent('page'), link.click({ modifiers: ['ControlOrMeta'] })]);
    expect(tab.url()).toContain('orders');
    await link.click();
    expect(page.url()).toBe(url);
  });

  test('with unsaved changes, in the condensed row: "Keep editing" gives the arrow the focus back @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'floorplans-object-page-layout--use-case-hr-employee-no-play');
    await page.getByRole('textbox', { name: 'Job title' }).fill('Buyer');
    // A title on one line without actions has no condensed form: nothing to gain.
    await page.getByRole('heading', { level: 1 }).evaluate((el) => (el.firstChild!.nodeValue = 'Employee '.repeat(12)));
    await condense(page);
    await arrow(page).click();
    const dialog = page.getByRole('dialog', { name: 'Unsaved changes' });
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(arrow(page)).toBeFocused();
    await expect(header(page)).toHaveAttribute('data-object-page-condensed', '');
    expect((await look(page)).corners).toEqual(ALL);
  });

  test('at rest nothing is written on the header, natural or condensed @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};actions:two;title:${words(8)}`);
    for (const top of [0, 60, 120, 200, END]) {
      await scrollTo(page, top);
      await twoFrames(page);
      const writes = await header(page).evaluate(async (el) => {
        let count = 0;
        const observer = new MutationObserver((records) => (count += records.length));
        observer.observe(el, { attributes: true, subtree: true, childList: true });
        for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
        observer.disconnect();
        return count;
      });
      expect(writes, `at ${top}`).toBe(0);
    }
  });

  test('actions that render nothing take no room', async ({ page }) => {
    await open(page, 375, 667, BACK);
    await header(page).evaluate((el) => el.children[1]!.replaceChildren());
    await expect(header(page).locator('> :nth-child(2)')).toHaveCSS('display', 'none');
  });

  test('text at 200%, 375px: no label of the condensed row is broken inside a word, and the arrow is whole @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};actions:three;title:${words(3)}`);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await condense(page);
    const broken = await header(page).evaluate((el) =>
      [...el.querySelectorAll(':scope > :nth-child(2) button')].filter((button) => {
        // Every label is one word: more than one line of its text is a word cut in two.
        const range = document.createRange();
        range.selectNodeContents(document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode()!);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
      }).map((button) => button.textContent),
    );
    expect(broken).toEqual([]);
    expect((await look(page)).corners).toEqual(ALL);
  });
});

test.describe('Object Page: "Scroll to top" (#1185)', () => {
  test('a press on the condensed title goes to the top: natural, the title has the focus, the first section is the current one @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};title:${words(8)}`);
    const heading = page.getByRole('heading', { level: 1 });
    const name = (await heading.textContent())!;
    await expect(toTop(page)).toHaveCount(0);
    await condense(page);
    await expect(page.getByRole('navigation').locator('[aria-current]')).not.toHaveText('General');
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
    const box = (await heading.boundingBox())!;
    await page.mouse.click(box.x + 20, box.y + box.height / 2);
    await expect.poll(() => scrollTop(page)).toBe(0);
    await expect(header(page)).not.toHaveAttribute('data-object-page-condensed');
    await expect(heading).toBeFocused();
    await expect(toTop(page)).toHaveCount(0);
    await expect(page.getByRole('navigation').locator('[aria-current]')).toHaveText('General');
  });

  test('from the keyboard; it is not in the Tab order of the natural header', async ({ page }) => {
    await open(page, 375, 667, `${BACK};title:${words(8)}`);
    await arrow(page).focus();
    await page.keyboard.press('Tab');
    await expect(header(page).locator('> :nth-child(2) button')).toBeFocused();
    await condense(page);
    await arrow(page).focus();
    await page.keyboard.press('Tab');
    await expect(toTop(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => scrollTop(page)).toBe(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('the page is scrolled back by other means: the control keeps the focus, and goes when it loses it @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};title:${words(8)}`);
    await condense(page);
    await toTop(page).focus();
    await scrollTo(page, 0);
    await expect(header(page)).not.toHaveAttribute('data-object-page-condensed');
    await twoFrames(page);
    await expect(toTop(page)).toBeFocused();
    await arrow(page).focus();
    await expect(toTop(page)).toHaveCount(0);
  });

  test('a link in the condensed title is still the one that is pressed @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};actions:three;link:!true;title:Record`);
    await condense(page);
    expect(
      await page.getByRole('heading', { level: 1 }).getByRole('link', { name: 'Details' }).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === el;
      }),
    ).toBe(true);
  });

  test('print, from a condensed page: no arrow, no control, and the title takes their room @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};title:${words(8)}`);
    await condense(page);
    await toTop(page).focus();
    await page.emulateMedia({ media: 'print' });
    await expect(arrow(page)).toHaveCount(0);
    await expect(toTop(page)).toHaveCount(0);
    const s = await look(page);
    near(s.title.left + 4, 16, 0.5);
    near(s.subtitle!.left, 16, 0.5);
    expect(s.lines).toBeGreaterThan(1);
  });

  test('axe is clean, condensed with the arrow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'floorplans-object-page-layout--way-back-scrolled');
    await condense(page);
    await expectNoA11yViolations(page);
  });
});
