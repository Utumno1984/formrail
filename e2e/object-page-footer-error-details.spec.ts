import { expect, test, type Page } from '@playwright/test';
import { settleMotion } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #789: an error message in the save bar is never truncated (two lines, then an inline "Show details"), and the
// footer keeps a stable reserved height.

const STORY = 'floorplans-object-page-footer--long-error-manual';
const FOOTER = '[data-object-page-footer]';
const TEXT = '[data-object-page-footer-text]';
const SCROLLER = '[data-object-page-scroller]';

// Storybook's URL syntax for args allows letters, digits, spaces, `_` and `-` only.
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i + 1}`).join(' ');
const MESSAGES = {
  none: '',
  short: 'Save failed',
  long: words(24), // about 150 characters
  medium: words(60), // four to six lines on a phone
  veryLong: words(120),
  huge: words(400),
} as const;

const open = (page: Page, message: string, tone = 'error') =>
  gotoStory(page, STORY, `message:${message.replaceAll(' ', '+')};messageTone:${tone}`);

const footerHeight = (page: Page) => page.locator(FOOTER).evaluate((el) => el.getBoundingClientRect().height);

for (const width of [320, 375, 768, 1280]) {
  test.describe(`error message in the save bar at ${width}px`, () => {
    test.use({ viewport: { width, height: 700 }, hasTouch: width < 800 });

    test('a 150-character message wraps onto at most two lines inside the footer, with no horizontal overflow', async ({ page }) => {
      await open(page, MESSAGES.long);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
      const geometry = await page.evaluate(
        ([textSel, footerSel]) => {
          const text = document.querySelector(textSel!)!;
          const footer = document.querySelector(footerSel!)!.getBoundingClientRect();
          const box = text.getBoundingClientRect();
          const style = getComputedStyle(text);
          return {
            lineHeight: parseFloat(style.lineHeight),
            clamp: style.getPropertyValue('-webkit-line-clamp'),
            nowrap: style.whiteSpace === 'nowrap',
            height: box.height,
            insideFooter: box.top >= footer.top && box.bottom <= footer.bottom && box.left >= footer.left && box.right <= footer.right,
          };
        },
        [TEXT, FOOTER],
      );
      expect(geometry.insideFooter).toBe(true);
      expect(geometry.nowrap).toBe(false);
      expect(geometry.clamp).toBe('2');
      expect(geometry.height).toBeLessThanOrEqual(geometry.lineHeight * 2 + 1);
      // The full text is in the DOM (and in the live region); only the visual clamp hides the rest.
      await expect(page.locator(TEXT)).toHaveText(MESSAGES.long);
    });

    test('the footer and the page above it are as tall with no message, a one-line message and a long error (from 640px; below it the bar grows with a message)', async ({
      page,
    }) => {
      test.skip(width < 640, 'below 640px the message row reserves no height: see the phone tests');
      const heights: number[] = [];
      const scrollerHeights: number[] = [];
      for (const message of [MESSAGES.none, MESSAGES.short, MESSAGES.long, MESSAGES.veryLong]) {
        await open(page, message);
        heights.push(await footerHeight(page));
        scrollerHeights.push(await page.locator(SCROLLER).evaluate((el) => el.getBoundingClientRect().height));
      }
      expect(new Set(heights).size, `footer heights ${heights}`).toBe(1);
      expect(new Set(scrollerHeights).size, `scroller heights ${scrollerHeights}`).toBe(1);
    });

    test('info, success and warning stay on one truncated line, with no details control', async ({ page }) => {
      test.skip(width < 640, 'below 640px the bar grows with any message: see the phone tests');
      await open(page, MESSAGES.none);
      const resting = await footerHeight(page);
      for (const tone of ['info', 'success', 'warning']) {
        await open(page, MESSAGES.veryLong, tone);
        await expect(page.getByRole('button', { name: /details/i })).toHaveCount(0);
        await expect(page.locator(TEXT)).toHaveCount(0);
        expect(await footerHeight(page)).toBe(resting);
      }
    });
  });
}

test.describe('"Show details" on a phone', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('the play function passes (show, read, hide, focus stays on the button)', async ({ page }) => {
    await expectPlayToPass(page, 'floorplans-object-page-footer--long-error');
  });

  test('the visual stories open their panel (realistic and very long message)', async ({ page }) => {
    await expectPlayToPass(page, 'floorplans-object-page-footer--long-error-panel');
    await expectPlayToPass(page, 'floorplans-object-page-footer--long-error-panel-very-long');
  });

  test('shows only when the text is really clamped', async ({ page }) => {
    await open(page, MESSAGES.short);
    await expect(page.getByRole('button', { name: 'Show details' })).toHaveCount(0);
    await open(page, MESSAGES.long);
    await expect(page.getByRole('button', { name: 'Show details' })).toBeVisible();
  });

  test('tap, Enter and Space open the panel with the aria state; Escape returns the focus; the bar never changes', async ({ page }) => {
    await open(page, MESSAGES.long);
    // By attribute: while the sheet is open the page behind it is out of the accessibility tree.
    const show = page.locator('[data-object-page-footer-details]');
    await expect(show).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await expect(show).not.toHaveAttribute('aria-controls', /.*/);
    const resting = await footerHeight(page);

    await show.tap();
    const panel = page.getByRole('dialog', { name: 'Error details' });
    await expect(panel).toBeVisible();
    await expect(show).toHaveAttribute('aria-expanded', 'true');
    expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    expect(await footerHeight(page)).toBe(resting);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(show).toBeFocused();
    await expect(show).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(show).toBeFocused();
    await page.keyboard.press('Space');
    await expect(panel).toBeVisible();
  });

  test('with the text zoomed to 200% two lines are still shown and the control is reachable', async ({ page }) => {
    await open(page, MESSAGES.long);
    await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
    const show = page.getByRole('button', { name: 'Show details' });
    await expect(show).toBeVisible();
    const footer = (await page.locator(FOOTER).boundingBox())!;
    const button = (await show.boundingBox())!;
    expect(button.x).toBeGreaterThanOrEqual(footer.x);
    expect(button.x + button.width).toBeLessThanOrEqual(footer.x + footer.width + 1);
    const text = await page.locator(TEXT).evaluate((el) => ({
      h: el.getBoundingClientRect().height,
      lh: parseFloat(getComputedStyle(el).lineHeight),
    }));
    expect(text.h).toBeLessThanOrEqual(text.lh * 2 + 1);
  });

  test('the live region reads the tone and the full message, never "Show details"', async ({ page }) => {
    await open(page, MESSAGES.long);
    const status = page.getByRole('status');
    await expect(status).toHaveText(`Error: ${MESSAGES.long}`);
    await expect(status.getByRole('button')).toHaveCount(0);
  });
});

test.describe('"Show details" on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the footer keeps its height for a long message and a very long one: the bar never grows', async ({ page }) => {
    await open(page, MESSAGES.none);
    const resting = await footerHeight(page);
    await open(page, MESSAGES.long);
    expect(await footerHeight(page)).toBe(resting);
    await open(page, MESSAGES.veryLong);
    await page.getByRole('button', { name: 'Show details' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await footerHeight(page)).toBe(resting);
  });

  const twoFrames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  test('a click on "Show details" while the panel is open closes it (it is the toggle, not a press outside that reopens it)', async ({
    page,
  }) => {
    await open(page, MESSAGES.veryLong);
    const show = page.getByRole('button', { name: 'Show details' });
    const panel = page.getByRole('dialog', { name: 'Error details' });
    await show.click();
    await expect(panel).toBeVisible();
    await expect(show).toHaveAttribute('aria-expanded', 'true');
    await show.click();
    await expect(panel).toHaveCount(0);
    await twoFrames(page);
    await expect(panel).toHaveCount(0);
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await expect(show).toBeFocused();
  });

  test('a press outside: on a non-interactive point of the bar the focus returns to "Show details"; on Save or on the page it stays there', async ({
    page,
  }) => {
    await open(page, MESSAGES.veryLong);
    const show = page.getByRole('button', { name: 'Show details' });
    const panel = page.getByRole('dialog', { name: 'Error details' });

    // An empty point of the bar, between the message (and its control) and the actions.
    await show.click();
    await expect(panel).toBeVisible();
    const blank = await page.locator(FOOTER).evaluate((bar) => {
      const end = Math.max(
        ...[...bar.querySelectorAll('[data-object-page-footer-text], [data-object-page-footer-details]')].map((el) => el.getBoundingClientRect().right),
      );
      const start = Math.min(...[...bar.querySelectorAll('[data-object-page-footer-actions] button')].map((el) => el.getBoundingClientRect().left));
      const box = bar.getBoundingClientRect();
      const point = { x: (end + start) / 2, y: box.top + box.height / 2 };
      const hit = document.elementFromPoint(point.x, point.y);
      return { ...point, gap: start - end, inBar: !!hit && bar.contains(hit), interactive: !!hit?.closest('button, a, input, [tabindex="0"]') };
    });
    expect(blank.gap).toBeGreaterThan(16);
    expect(blank.inBar).toBe(true);
    expect(blank.interactive).toBe(false);
    await page.mouse.click(blank.x, blank.y);
    await expect(panel).toHaveCount(0);
    await expect(show).toBeFocused();

    // Another control: the focus stays where the user put it.
    await show.click();
    await expect(panel).toBeVisible();
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(panel).toHaveCount(0);
    await twoFrames(page);
    await expect(save).toBeFocused();

    // The page's content: the scroller is a keyboard stop (tabindex=0, it scrolls with the arrows) and takes the
    // focus on the press, so the focus stays there, as with the other popovers (DatePicker, Menu).
    await show.click();
    await expect(panel).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(panel).toHaveCount(0);
    await twoFrames(page);
    expect(await page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, SCROLLER)).toBe(true);
  });
});

// `setArgs` (below) updates the args the way the Controls panel does, with no remount.
for (const [name, viewport] of [
  ['phone', { width: 375, height: 667 }],
  ['desktop', { width: 1280, height: 800 }],
] as const) {
  test.describe(`a new error after the previous one went away (${name})`, () => {
    test.use({ viewport });

    test('does not reopen the panel that was open when the error went away', async ({ page }) => {
      await open(page, MESSAGES.veryLong);
      const show = page.getByRole('button', { name: 'Show details' });
      const panel = page.getByRole('dialog', { name: 'Error details' });
      await show.click();
      await expect(panel).toBeVisible();
      await setArgs(page, { message: '' });
      await expect(panel).toHaveCount(0);
      await expect(show).toHaveCount(0);
      await setArgs(page, { message: MESSAGES.huge });
      await expect(show).toBeVisible();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect(panel).toHaveCount(0);
      await expect(show).toHaveAttribute('aria-expanded', 'false');
    });
  });
}

// The panel with the whole message: a popover above the control from 640px, a bottom sheet below. Never cut, normal
// scrolling, a Close action, the focus in and back out, inside the viewport.
for (const [name, viewport] of [
  ['phone', { width: 375, height: 667 }],
  ['tablet', { width: 768, height: 700 }],
  ['desktop', { width: 1280, height: 800 }],
] as const) {
  for (const [kind, message] of [
    ['a realistic message', MESSAGES.medium],
    ['a huge message', MESSAGES.huge],
  ] as const) {
    test.describe(`the details panel with ${kind} (${name})`, () => {
      test.use({ viewport, hasTouch: viewport.width < 800 });

      test('opens inside the viewport, over the bar, with the focus in; the text is readable to the end; Close, Escape and a press outside return the focus', async ({
        page,
      }) => {
        await open(page, message);
        const show = page.getByRole('button', { name: 'Show details' });
        const resting = await footerHeight(page);
        await show.click();
        const panel = page.getByRole('dialog', { name: 'Error details' });
        await expect(panel).toBeVisible();
        expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
        await expect(panel.getByRole('button', { name: 'Close' })).toBeFocused();
        expect(await footerHeight(page)).toBe(resting);

        // The geometry of the panel at rest: below 640px the sheet slides up from under the bottom edge (`rop-modal-in`),
        // so while it moves its box is still partly below the viewport by design.
        await settleMotion(page);
        const box = (await panel.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
        if (viewport.width >= 640) {
          // The popover sits above the bar, not over it.
          const bar = (await page.locator(FOOTER).boundingBox())!;
          expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 0.5);
        }
        await expectNoHorizontalOverflow(page.locator('#storybook-root'));

        // The text, to its last word, by scrolling the panel's own scroll box.
        const text = panel.locator('[data-object-page-footer-panel-text]');
        await expect(text).toHaveText(message);
        const reached = await text.evaluate((el) => {
          let scroller: HTMLElement | null = el as HTMLElement;
          while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1 && getComputedStyle(scroller).overflowY !== 'visible'))
            scroller = scroller.parentElement;
          if (scroller) scroller.scrollTop = scroller.scrollHeight;
          const range = document.createRange();
          range.selectNodeContents(el);
          const rects = [...range.getClientRects()];
          const last = rects[rects.length - 1]!;
          const bound = (scroller ?? el).getBoundingClientRect();
          return { scrolls: !!scroller, inside: last.bottom <= bound.bottom + 1 && last.top >= bound.top - 1 };
        });
        expect(reached.inside).toBe(true);
        if (message === MESSAGES.huge) expect(reached.scrolls).toBe(true);

        await panel.getByRole('button', { name: 'Close' }).last().click();
        await expect(panel).toHaveCount(0);
        await expect(show).toBeFocused();
        await show.click();
        await expect(panel).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
        await expect(show).toBeFocused();
        if (viewport.width >= 640) {
          await show.click();
          await expect(panel).toBeVisible();
          await page.mouse.click(5, 5);
          await expect(panel).toHaveCount(0);
        }
      });
    });
  }
}

test.describe('the details panel and the virtual keyboard (phone)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('with a 300px keyboard the sheet stays inside the visual viewport, its text still scrollable', async ({ page }) => {
    await page.addInitScript(() => {
      const target = new EventTarget();
      let keyboard = 0;
      const vv = Object.defineProperties(target, {
        offsetTop: { value: 0 },
        offsetLeft: { value: 0 },
        pageTop: { value: 0 },
        pageLeft: { value: 0 },
        scale: { value: 1 },
        height: { get: () => window.innerHeight - keyboard },
        width: { get: () => window.innerWidth },
      });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
      (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard = (px) => {
        keyboard = px;
        target.dispatchEvent(new Event('resize'));
      };
    });
    await open(page, MESSAGES.huge);
    await page.getByRole('button', { name: 'Show details' }).tap();
    const panel = page.getByRole('dialog', { name: 'Error details' });
    await expect(panel).toBeVisible();
    await page.evaluate(() => (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard(300));
    await expect
      .poll(async () => {
        const b = (await panel.boundingBox())!;
        return b.y >= 0 && b.y + b.height <= 667 - 300 + 1;
      })
      .toBe(true);
    await expect(panel.getByRole('button', { name: 'Close' }).last()).toBeVisible();
  });
});

test.describe('the details control on a phone', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('the message takes the whole width and the control sits under it, aligned to the start, with a 44px hit area', async ({ page }) => {
    await open(page, MESSAGES.long);
    const g = await page.evaluate(
      ([textSel, footerSel]) => {
        const t = document.querySelector(textSel!)!.getBoundingClientRect();
        const btn = document.querySelector('[data-object-page-footer-details]')!;
        const b = btn.getBoundingClientRect();
        const f = document.querySelector(footerSel!)!.getBoundingClientRect();
        return {
          textRight: t.right,
          textBottom: t.bottom,
          btnTop: b.top,
          btnLeft: b.left,
          footerLeft: f.left,
          hit: parseFloat(getComputedStyle(btn, '::after').height),
        };
      },
      [TEXT, FOOTER],
    );
    expect(g.textRight).toBeGreaterThan(375 - 16 - 8);
    expect(g.btnTop).toBeGreaterThanOrEqual(g.textBottom - 1);
    expect(g.btnLeft).toBeLessThan(g.footerLeft + 60);
    expect(g.hit).toBeGreaterThanOrEqual(44);
  });
});

test.describe('measure on a wide desktop', () => {
  test.use({ viewport: { width: 1440, height: 800 } });

  const measure = (page: Page) =>
    page.locator(TEXT).evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;width:80ch;visibility:hidden';
      el.appendChild(probe);
      const limit = probe.getBoundingClientRect().width;
      probe.remove();
      // The text alone: its box has room for the focus line on each side.
      const css = getComputedStyle(el);
      return { width: el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), limit };
    });

  test('the error text is no wider than about 80 characters', async ({ page }) => {
    await open(page, MESSAGES.veryLong);
    const r = await measure(page);
    expect(r.width).toBeLessThanOrEqual(r.limit + 1);
  });

  // The room for the focus line takes nothing from the text, also where the app sets border-box on everything.
  for (const sizing of ['content-box', 'border-box']) {
    test(`a long error text is about 80 characters wide (${sizing})`, async ({ page }) => {
      await open(page, MESSAGES.veryLong);
      await page.addStyleTag({ content: `*, ::before, ::after { box-sizing: ${sizing}; }` });
      const r = await measure(page);
      expect(Math.abs(r.width - r.limit)).toBeLessThanOrEqual(1);
    });
  }
});

// Below 640px the message row reserves nothing without a message: the bar grows upward when one arrives, the content
// being read does not move and the last field stays visible above the bar.
test.describe('the bar at rest and with a message on a phone', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('at rest the bar is as tall as its actions (plus the border); an error grows it upward without moving the content', async ({
    page,
  }) => {
    await open(page, MESSAGES.none);
    const actions = await page.locator(`${FOOTER} > :last-child`).evaluate((el) => el.getBoundingClientRect().height);
    const resting = await footerHeight(page);
    expect(resting).toBeCloseTo(actions + 1, 0);
    expect(resting).toBeLessThan(actions + 4);

    const scroller = page.locator(SCROLLER);
    const bottomOfScroller = await scroller.evaluate((el) => el.getBoundingClientRect().bottom);
    const readingTop = await scroller.evaluate((el) => {
      const h = el.querySelector('h1, h2, h3');
      return h ? h.getBoundingClientRect().top : 0;
    });
    const top = await scroller.evaluate((el) => el.scrollTop);

    await open(page, MESSAGES.long);
    const grown = await footerHeight(page);
    expect(grown).toBeGreaterThan(resting + 20);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(top);
    expect(await scroller.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(bottomOfScroller);
    const readingTopAfter = await scroller.evaluate((el) => {
      const h = el.querySelector('h1, h2, h3');
      return h ? h.getBoundingClientRect().top : 0;
    });
    expect(readingTopAfter).toBe(readingTop);

    // Scrolled to the end, the last content is above the bar, not under it.
    await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const box = await page.evaluate(
      ([scrollerSel, footerSel]) => {
        const sc = document.querySelector(scrollerSel!)!;
        const last = sc.lastElementChild!.getBoundingClientRect();
        return {
          lastBottom: last.bottom,
          footerTop: document.querySelector(footerSel!)!.getBoundingClientRect().top,
        };
      },
      [SCROLLER, FOOTER],
    );
    expect(box.lastBottom).toBeLessThanOrEqual(box.footerTop + 0.5);
  });
});

const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
  page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', {
      storyId: w.__STORYBOOK_PREVIEW__.currentRender.id,
      updatedArgs: args,
    });
  }, updatedArgs);

// The focus on the details control never falls to <body> when the control goes away (WCAG 2.4.3).
test.describe('the focus when the details control goes away (phone)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  for (const expanded of [false, true]) {
    for (const [name, args, target] of [
      ['info', { messageTone: 'info' }, 'truncated text'],
      ['success', { messageTone: 'success', message: 'Saved' }, 'truncated text'],
      ['warning', { messageTone: 'warning' }, 'truncated text'],
      ['no message', { message: '' }, 'region'],
    ] as const) {
      test(`${expanded ? 'panel open' : 'closed'}: ${name}`, async ({ page }) => {
        await open(page, MESSAGES.long);
        if (expanded) await page.getByRole('button', { name: 'Show details' }).click();
        else await page.getByRole('button', { name: 'Show details' }).focus();
        await setArgs(page, args);
        await expect(page.getByRole('button', { name: /details/ })).toHaveCount(0);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false);
        const active = await page.evaluate(() => {
          const el = document.activeElement!;
          return {
            body: el === document.body,
            region: el.getAttribute('role') === 'region',
            inFooter: !!el.closest('[data-object-page-footer]'),
          };
        });
        expect(active.body).toBe(false);
        expect(active.inFooter).toBe(true);
        expect(active.region).toBe(target === 'region');
        if (target === 'region') {
          // With a keyboard in use the region shows the system's ring, not the browser default.
          await page.keyboard.press('Shift');
          const ring = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement;
            const probe = document.createElement('span');
            probe.style.color = 'var(--color-rop-focus)';
            document.body.append(probe);
            const focus = getComputedStyle(probe).color;
            probe.remove();
            const cs = getComputedStyle(el);
            return {
              visible: el.matches(':focus-visible'),
              color: cs.outlineColor,
              width: cs.outlineWidth,
              offset: cs.outlineOffset,
              focus,
            };
          });
          expect(ring.visible).toBe(true);
          expect(ring.width).toBe('2px');
          expect(ring.offset).toBe('-2px');
          expect(ring.color).toBe(ring.focus);
        }
      });
    }
  }
});

test.describe('the details control on a coarse pointer does not take the text', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  for (const expanded of [false]) {
    test(`${expanded ? 'expanded' : 'collapsed'}: the last visible text line is the text, not the control; the touch area does not reach the actions`, async ({
      page,
    }) => {
      await open(page, MESSAGES.medium);
      if (expanded) await page.getByRole('button', { name: 'Show details' }).click();
      const r = await page.evaluate(
        ([textSel]) => {
          const text = document.querySelector(textSel!)!;
          const box = text.getBoundingClientRect();
          const btn = document.querySelector('[data-object-page-footer-details]')!;
          const b = btn.getBoundingClientRect();
          const after = getComputedStyle(btn, '::after');
          const hit = document.elementFromPoint(box.left + 20, box.bottom - 4);
          const actions = document.querySelector('[data-object-page-footer-actions]')!.getBoundingClientRect();
          const reach = b.bottom - parseFloat(after.bottom);
          return {
            onText: !!hit && text.contains(hit),
            onButton: !!hit && btn.contains(hit),
            reach,
            actionsTop: actions.top,
          };
        },
        [TEXT],
      );
      expect(r.onButton).toBe(false);
      expect(r.onText).toBe(true);
      expect(r.reach).toBeLessThanOrEqual(r.actionsTop + 0.5);
    });
  }
});

// The details control starts where the text it controls starts (the icon and its gap), closed and open.
test.describe('the details control lines up with the text (phone)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  for (const expanded of [false]) {
    test(expanded ? 'open' : 'closed', async ({ page }) => {
      await open(page, MESSAGES.medium);
      if (expanded) await page.getByRole('button', { name: 'Show details' }).click();
      const left = await page.evaluate((textSel) => {
        // What is written, not the boxes: the box of the text has room for the focus line on each side.
        const leftOf = (selector: string) => {
          const range = document.createRange();
          range.selectNodeContents(document.querySelector(selector)!);
          return range.getBoundingClientRect().left;
        };
        return { control: leftOf('[data-object-page-footer-details]'), text: leftOf(textSel) };
      }, TEXT);
      expect(Math.abs(left.control - left.text)).toBeLessThanOrEqual(1);
    });
  }
});
