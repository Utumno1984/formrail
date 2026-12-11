import { devices, expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectFocusFillVisible } from './helpers/focus-fill';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const ID = 'navigation-breadcrumb--';

test.describe('Navigation/Breadcrumb', () => {
  test('the Playground and AsChildRecipe play functions pass and axe is clean', async ({ page }) => {
    await expectPlayToPass(page, `${ID}playground`);
    await expectNoA11yViolations(page);
    await expectPlayToPass(page, `${ID}as-child-recipe`);
    await expectNoA11yViolations(page);
  });

  test('every story is free of a11y violations', async ({ page }) => {
    for (const id of ['two-items', 'separators', 'six-long-truncated', 'unbroken-code', 'shortened']) {
      await gotoStory(page, `${ID}${id}`);
      await expectNoA11yViolations(page);
    }
  });

  test('Tab crosses only the links and the button of the hidden ones, in visual order; the current item is skipped', async ({ page }) => {
    await gotoStory(page, `${ID}six-long-truncated`);
    const stops = page.locator('nav').locator('a, button');
    expect(await stops.count()).toBe(3);
    const xs: number[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      xs.push(await page.evaluate(() => document.activeElement!.getBoundingClientRect().left));
    }
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement!.closest('nav'))).toBeNull();
  });

  test('the filled focus of every link is fully visible, also when the item is truncated', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await gotoStory(page, `${ID}six-long-truncated`);
    const links = page.getByRole('link');
    for (let i = 0; i < (await links.count()); i++) await expectFocusFillVisible(links.nth(i));
  });

  test('six long items at 375px: the first, the hidden ones, the current page; ellipsis on one line, no horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await gotoStory(page, `${ID}six-long-truncated`);
    await expectNoHorizontalOverflow(page.locator('body'));
    const m = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(m.scroll).toBeLessThanOrEqual(m.client);
    await expect(page.locator('nav li')).toHaveCount(3);
    const items = await page.locator('nav li:not(:has(button))').evaluateAll((els) =>
      els.map((li) => {
        const text = li.querySelector('[class*="text-ellipsis"]') as HTMLElement;
        const r = li.getBoundingClientRect();
        return {
          width: r.width,
          right: r.right,
          truncated: text.scrollWidth > text.clientWidth,
          lineHeight: text.getBoundingClientRect().height,
          overflow: getComputedStyle(text).overflow,
          ws: getComputedStyle(text).whiteSpace,
        };
      }),
    );
    expect(items.every((i) => i.truncated)).toBe(true);
    expect(items.every((i) => i.overflow === 'hidden' && i.ws === 'nowrap')).toBe(true);
    expect(new Set(items.map((i) => i.lineHeight)).size).toBe(1); // one line each
    // The first item keeps six letters at least, the current page is wider.
    expect(await page.getByRole('link').evaluate((el) => {
      const probe = document.createElement('span');
      probe.textContent = `${el.textContent!.slice(0, 6)}…`;
      el.after(probe);
      const { width } = probe.getBoundingClientRect();
      probe.remove();
      return el.getBoundingClientRect().width - width;
    })).toBeGreaterThanOrEqual(0);
    expect(Math.max(...items.map((i) => i.right))).toBeLessThanOrEqual(375);
    // Every link keeps a real box (a zero-width link would have no focus ring and no hover target).
    const links = page.getByRole('link');
    for (let i = 0; i < (await links.count()); i++) {
      await expect(links.nth(i)).toBeVisible();
      expect((await links.nth(i).boundingBox())!.width).toBeGreaterThanOrEqual(20);
    }
  });

  test('a short or icon-only item keeps its natural width (no inflated minimum)', async ({ page }) => {
    await gotoStory(page, `${ID}separators`);
    const w = await page.getByRole('link', { name: 'Home' }).first().evaluate((a) => a.closest('li')!.getBoundingClientRect().width);
    expect(w).toBeLessThanOrEqual(20);
  });

  test('the current item has priority: it is truncated less than the previous ones, which are narrower', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await gotoStory(page, `${ID}six-long-truncated`);
    const w = await page.locator('nav li').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    const current = w[w.length - 1]!;
    for (const prev of w.slice(0, -1)) expect(current).toBeGreaterThan(prev);
  });

  test('each previous item has a real max-width on its container (not only text-overflow)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, `${ID}six-long-truncated`);
    const widths = await page.locator('nav li').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    for (const w of widths.slice(0, -1)) expect(w).toBeLessThanOrEqual(16 * 16 + 1 + 40 /* separator */);
  });

  test('an unbroken 90-character code truncates instead of overflowing at 280px', async ({ page }) => {
    await gotoStory(page, `${ID}unbroken-code`);
    await expectNoHorizontalOverflow(page.getByTestId('container'));
  });

  test('no tooltip at mount; hovering a truncated link shows the full text; a short one shows nothing', async ({ page }) => {
    await gotoStory(page, `${ID}six-long-truncated`);
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.getByRole('link', { name: 'Home of the finance department' }).hover();
    await expect(page.getByRole('tooltip')).toHaveText('Home of the finance department');
    await page.mouse.move(0, 700, { steps: 8 });
    await expect(page.getByRole('tooltip')).toHaveCount(0);

    await gotoStory(page, `${ID}two-items`);
    await page.getByRole('link', { name: 'Invoices' }).hover();
    await page.waitForTimeout(800);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('the first item has no visible separator; later ones do; a single item shows none', async ({ page }) => {
    await gotoStory(page, `${ID}separators`);
    const info = await page.locator('nav').evaluateAll((navs) =>
      navs.map((n) =>
        Array.from(n.querySelectorAll('[data-rop-breadcrumb-separator]')).map((s) => s.getClientRects().length > 0),
      ),
    );
    expect(info[0]).toEqual([false, true, true]);
    expect(info[1]).toEqual([false, true, true]);
    expect(info[2]).toEqual([false]);
  });

  test('RTL: the order is reversed, the chevron is drawn mirrored, the slash is not', async ({ page }) => {
    await gotoStory(page, `${ID}separators`);
    const chevron = page.getByRole('navigation', { name: 'Breadcrumb chevron' });
    const slash = page.getByRole('navigation', { name: 'Breadcrumb slash' });
    const sep = (nav: typeof chevron) =>
      nav
        .locator('[data-rop-breadcrumb-separator]')
        .nth(1)
        .evaluate((e) => ({ text: e.textContent, direction: getComputedStyle(e).direction }));
    const order = (nav: typeof chevron) =>
      nav.evaluate((n) => ({
        first: n.querySelector('li')!.getBoundingClientRect().left,
        last: n.querySelector('li:last-child')!.getBoundingClientRect().left,
      }));
    const ltr = await order(chevron);
    expect(await sep(chevron)).toEqual({ text: '›', direction: 'ltr' });
    expect(ltr.first).toBeLessThan(ltr.last);
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    const rtl = await order(chevron);
    expect(rtl.first).toBeGreaterThan(rtl.last);
    // U+203A is a Bidi_Mirrored character: resolved in an RTL context the browser draws it mirrored.
    expect(await sep(chevron)).toEqual({ text: '›', direction: 'rtl' });
    expect((await sep(slash)).text).toBe('/');
  });

  test('an icon-only link keeps its accessible name from the hidden text', async ({ page }) => {
    await gotoStory(page, `${ID}separators`);
    await expect(page.getByRole('link', { name: 'Home' }).first()).toBeVisible();
  });

  test('only the last item has aria-current, and separators are not in the accessibility tree', async ({ page }) => {
    await gotoStory(page, `${ID}two-items`);
    await expect(page.locator('nav [aria-current="page"]')).toHaveText('2026-0142');
    await expect(page.locator('nav [aria-current]')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem')).toHaveCount(2);
  });
});

const MORE = 'Show hidden path items';
const path = (page: Page) => page.locator('nav li').evaluateAll((els) => els.map((li) => li.textContent!.slice(1)));
const hidden = (page: Page) => page.getByRole('button', { name: MORE });
const menuItems = (page: Page) => page.getByRole('menuitem').allTextContents();
const ALL = ['Home', 'Workspaces', 'Northern region', 'Public documents', 'Archive of the year', 'Annual report'];

/** Sets the width of the container and reads the list right after the first frame that has it is painted. */
const resize = (page: Page, width: number) =>
  page.getByTestId('container').evaluate(
    (el, px) =>
      new Promise<{ overflow: number; height: number }>((resolve) => {
        el.style.width = `${px}px`;
        requestAnimationFrame(() =>
          setTimeout(() => {
            const nav = el.querySelector('nav')!;
            resolve({ overflow: nav.scrollWidth - nav.clientWidth, height: nav.getBoundingClientRect().height });
          }),
        );
      }),
    width,
  );

test.describe('Navigation/Breadcrumb, shortened', () => {
  test('the play function passes', async ({ page }) => {
    await expectPlayToPass(page, `${ID}shortened`);
  });

  test('what does not fit goes into the menu, at every step on one line of the same height', async ({ page }) => {
    await gotoStory(page, `${ID}shortened`);
    const steps: string[][] = [];
    for (let width = 700; width >= 150; width -= 25) {
      const { overflow, height } = await resize(page, width);
      expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
      expect(height).toBe(20);
      const now = await path(page);
      if (now.join() !== steps.at(-1)?.join()) steps.push(now);
    }
    expect(steps).toEqual([ALL, ['Home', '…', 'Archive of the year', 'Annual report'], ['Home', '…', 'Annual report']]);
    await hidden(page).click();
    expect(await menuItems(page)).toEqual(ALL.slice(1, 5));
    await page.keyboard.press('Escape');
    await resize(page, 700);
    expect(await path(page)).toEqual(ALL);
    await expect(hidden(page)).toHaveCount(0);
  });

  for (const width of [320, 375, 768, 1280]) {
    test(`six long items at ${width}px: the first, the hidden ones and the current page are in the list`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, `${ID}six-long-truncated`);
      await expect(hidden(page)).toHaveAttribute('aria-haspopup', 'menu');
      const items = await path(page);
      expect([items[0], items[1], items.at(-1)]).toEqual(['Home of the finance department', '…', 'INVOICE-2026-0142-ACME-MANUFACTURING-FINAL']);
      expect(items.length).toBe(width === 1280 ? 4 : 3);
      await expect(page.locator('nav [aria-current="page"]')).toHaveText(items.at(-1)!);
      expect((await page.locator('nav').boundingBox())!.height).toBe(20);
      await expectNoHorizontalOverflow(page.locator('body'));
    });
  }

  test('keyboard: Enter opens the menu and follows a link, Escape gives the focus back', async ({ page }) => {
    await gotoStory(page, `${ID}shortened`, 'width:360');
    await resize(page, 360);
    await hidden(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Workspaces' })).toBeFocused();
    await expect(page.getByRole('menuitem', { name: 'Workspaces' })).toHaveAttribute('href', '#1');
    await page.keyboard.press('Escape');
    await expect(hidden(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    // The link of the story cancels the click, as the one of a router does: the menu closes all the same.
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(hidden(page)).toBeFocused();
  });

  test('resizing never loses the focus: to the button of the hidden ones, and back to the list', async ({ page }) => {
    await gotoStory(page, `${ID}shortened`);
    await resize(page, 700);
    await page.getByRole('link', { name: 'Public documents' }).focus();
    await resize(page, 360);
    await expect(hidden(page)).toBeFocused();
    await resize(page, 700);
    await expect(page.getByRole('link', { name: 'Archive of the year' })).toBeFocused();
    // With the menu open: the focused link comes back to the list, and the menu does not open again later.
    await resize(page, 360);
    await hidden(page).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Northern region' })).toBeFocused();
    await resize(page, 700);
    await expect(page.getByRole('link', { name: 'Northern region' })).toBeFocused();
    await resize(page, 360);
    await expect(hidden(page)).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('in a row with something else, it sees the room come back, and settles', async ({ page }) => {
    await gotoStory(page, `${ID}shortened`);
    await page.getByTestId('container').evaluate((el) => {
      el.style.display = 'flex';
      el.insertAdjacentHTML('beforeend', '<span style="flex: 0 1 auto">Some words that can wrap to more lines</span>');
    });
    for (const [width, length] of [[360, 3], [1000, 6], [700, 4], [1000, 6]] as const) {
      await resize(page, width);
      await expect(page.locator('nav li')).toHaveCount(length);
    }
    // In the widths where the text gives way to a shorter path, the list must not go back and forth.
    for (let width = 900; width >= 600; width -= 10) {
      await resize(page, width);
      const changes = await page.locator('nav ol').evaluate(
        (ol) =>
          new Promise<number>((resolve) => {
            let seen = 0;
            const observer = new MutationObserver((records) => (seen += records.length));
            observer.observe(ol, { childList: true });
            setTimeout(() => (observer.disconnect(), resolve(seen)), 100);
          }),
      );
      expect(changes, `${width}px`).toBe(0);
    }
  });
});

test.describe('Navigation/Breadcrumb, shortened, under a finger', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType: _ignored, ...phone } = devices['Pixel 5'];
  test.use({ ...phone, viewport: { width: 375, height: 667 } });

  test('the button of the hidden ones has a 44px target', async ({ page }) => {
    await gotoStory(page, `${ID}shortened`);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'precondition').toBe(true);
    const reached = await hidden(page).evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      return [[x - 21.5, y], [x + 21.5, y], [x, y + 21.5]].map(([px, py]) => document.elementFromPoint(px!, py!) === el);
    });
    expect(reached).toEqual([true, true, true]);
  });
});
