import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass } from './helpers/story';

// Smoke test of the Page Layout skeleton on the built Storybook (title and body only story + Docs page).
for (const width of [375, 1280]) {
  test.describe(`Floorplans/Page Layout at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('title and body only: two rows, the body starts one row gap under the title row, no overflow', async ({ page }) => {
      await expectPlayToPass(page, 'floorplans-page-layout--title-and-body-only');
      const layout = page.getByTestId('layout');
      const geometry = await layout.evaluate((root) => {
        const [titleRow, body] = Array.from(root.children).map((c) => c.getBoundingClientRect());
        const style = getComputedStyle(root);
        return {
          count: root.children.length,
          titleBottom: titleRow!.bottom,
          bodyTop: body!.top,
          gap: parseFloat(style.rowGap),
          rootFontSize: parseFloat(style.fontSize),
          padding: style.padding,
          border: style.borderTopWidth,
        };
      });
      expect(geometry.count).toBe(2);
      expect(Math.abs(geometry.bodyTop - (geometry.titleBottom + 12))).toBeLessThanOrEqual(1);
      expect(geometry.gap).toBeCloseTo(12, 0);
      expect(geometry.rootFontSize).toBe(14);
      expect(geometry.padding).toBe('0px');
      expect(geometry.border).toBe('0px');
      await expectNoHorizontalOverflow(page.locator('body'));
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
      expect(m.s).toBeLessThanOrEqual(m.c);
      await expectNoA11yViolations(page);
    });

    test('a title wrapper whose content renders nothing is not laid out in the built CSS', async ({ page }) => {
      await expectPlayToPass(page, 'floorplans-page-layout--title-and-body-only');
      const result = await page.getByTestId('layout').evaluate((root) => {
        const titleRow = root.children[0]!.firstElementChild as HTMLElement;
        const wrapper = titleRow.firstElementChild as HTMLElement;
        const before = getComputedStyle(wrapper).display;
        wrapper.replaceChildren();
        const emptied = wrapper.matches(':empty');
        return { before, emptied, after: getComputedStyle(wrapper).display, height: wrapper.getBoundingClientRect().height };
      });
      expect(result.before).not.toBe('none');
      expect(result.emptied).toBe(true);
      expect(result.after).toBe('none');
      expect(result.height).toBe(0);
    });

    test('the Docs page renders its props table with no axe violation', async ({ page }) => {
      await page.goto('/iframe.html?viewMode=docs&id=floorplans-page-layout--docs');
      await expect(page.getByRole('heading', { name: 'Page Layout', level: 1 })).toBeVisible();
      await expect(page.locator('#storybook-docs table').first()).toBeVisible();
      // The Controls table is Storybook's own widget: its boolean toggles (the `with*` demo args) are not part of the page.
      await expectNoA11yViolations(page, { exclude: 'label[aria-label^="with"]' });
    });
  });
}
