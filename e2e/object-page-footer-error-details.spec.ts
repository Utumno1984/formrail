import { expect, test, type Page } from '@playwright/test';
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

    test('info and success stay on one truncated line, with no details control', async ({ page }) => {
      test.skip(width < 640, 'below 640px the bar grows with any message: see the phone tests');
      await open(page, MESSAGES.none);
      const resting = await footerHeight(page);
      for (const tone of ['info', 'success']) {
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

  test('shows only when the text is really clamped', async ({ page }) => {
    await open(page, MESSAGES.short);
    await expect(page.getByRole('button', { name: 'Show details' })).toHaveCount(0);
    await open(page, MESSAGES.long);
    await expect(page.getByRole('button', { name: 'Show details' })).toBeVisible();
  });

  test('tap, Enter and Space toggle the whole text, with the aria state and the focus on the button', async ({ page }) => {
    await open(page, MESSAGES.long);
    const show = page.getByRole('button', { name: 'Show details' });
    const textId = await page.locator(TEXT).getAttribute('id');
    await expect(show).toHaveAttribute('aria-controls', textId!);
    await expect(show).toHaveAttribute('aria-expanded', 'false');

    await show.tap();
    const hide = page.getByRole('button', { name: 'Hide details' });
    await expect(hide).toHaveAttribute('aria-expanded', 'true');
    await expect(hide).toBeFocused();
    expect(await page.locator(TEXT).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);

    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Show details' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: 'Hide details' })).toBeFocused();
  });

  test('expanding grows the footer upward without moving the page behind it', async ({ page }) => {
    await open(page, MESSAGES.long);
    const scroller = page.locator(SCROLLER);
    await scroller.evaluate((el) => (el.scrollTop = 120));
    const probe = () =>
      page.evaluate((sel) => {
        const s = document.querySelector(sel)!;
        const top = s.getBoundingClientRect().top;
        const first = Array.from(s.querySelectorAll('*')).find(
          (e) => e.getBoundingClientRect().top >= top && e.children.length === 0 && !!e.textContent,
        )!;
        return {
          top: first.getBoundingClientRect().top,
          scrollTop: s.scrollTop,
          windowScroll: window.scrollY,
          text: first.textContent,
        };
      }, SCROLLER);
    const before = await probe();
    const resting = await footerHeight(page);
    await page.getByRole('button', { name: 'Show details' }).tap();
    const after = await probe();
    expect(await footerHeight(page)).toBeGreaterThan(resting);
    expect(after.text).toBe(before.text);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    expect(after.scrollTop).toBe(before.scrollTop);
    expect(after.windowScroll).toBe(0);
    const footerBox = (await page.locator(FOOTER).boundingBox())!;
    expect(Math.abs(footerBox.y + footerBox.height - 667)).toBeLessThanOrEqual(1);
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

  test('the footer keeps its height for a long message; a very long one gets the control and may grow on demand', async ({ page }) => {
    await open(page, MESSAGES.none);
    const resting = await footerHeight(page);
    await open(page, MESSAGES.long);
    expect(await footerHeight(page)).toBe(resting);
    await open(page, MESSAGES.medium);
    await expect(page.getByRole('button', { name: 'Show details' })).toBeVisible();
    expect(await footerHeight(page)).toBe(resting);
    await page.getByRole('button', { name: 'Show details' }).click();
    expect(await footerHeight(page)).toBeGreaterThan(resting);
    expect(await footerHeight(page)).toBeLessThanOrEqual(800 * 0.4 + 1);
  });
});

// A message that does not fit under the cap (40% of the visual viewport) is never cut in the bar: "Show details" opens a
// dialog with the whole text, scrolling normally, and the focus comes back to the control.
for (const [name, viewport] of [
  ['phone', { width: 375, height: 667 }],
  ['tablet', { width: 768, height: 700 }],
  ['desktop', { width: 1280, height: 800 }],
] as const) {
  test.describe(`the whole message in a dialog (${name})`, () => {
    test.use({ viewport, hasTouch: viewport.width < 800 });

    test('opens with the focus inside, shows the text to its last word with no overflow, and Close and Escape return the focus', async ({ page }) => {
      await open(page, MESSAGES.huge);
      const show = page.getByRole('button', { name: 'Show details' });
      await expect(show).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(show).not.toHaveAttribute('aria-expanded', /.*/);
      const resting = await footerHeight(page);
      await show.click();
      const dialog = page.getByRole('dialog', { name: 'Error details' });
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      // The bar did not grow: the text is in the dialog.
      expect(await footerHeight(page)).toBe(resting);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
      // The whole message, readable to the end.
      const body = dialog.locator('[data-object-page-footer-dialog-text]');
      await expect(body).toHaveText(MESSAGES.huge);
      await body.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      const scroller = await dialog.evaluateHandle((el) => [...el.querySelectorAll<HTMLElement>('*')].find((e) => e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY !== 'visible') ?? el);
      await scroller.evaluate((el) => ((el as HTMLElement).scrollTop = (el as HTMLElement).scrollHeight));
      const last = await body.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const rects = [...r.getClientRects()];
        return rects[rects.length - 1]!.bottom;
      });
      expect(last).toBeLessThanOrEqual(viewport.height + 0.5);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));

      await dialog.getByRole('button', { name: 'Close' }).last().click();
      await expect(dialog).toHaveCount(0);
      await expect(show).toBeFocused();
      await show.click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(show).toBeFocused();
    });
  });
}

test.describe('a realistic message expands whole, in the bar (phone, tablet, desktop)', () => {
  for (const [name, viewport] of [
    ['phone', { width: 375, height: 667 }],
    ['tablet', { width: 768, height: 700 }],
    ['desktop', { width: 1280, height: 800 }],
  ] as const) {
    test(name, async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page, MESSAGES.medium);
      const show = page.getByRole('button', { name: 'Show details' });
      await expect(show).toHaveAttribute('aria-expanded', 'false');
      await show.click();
      await expect(page.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // Whole and not scrolling inside; Save, Cancel and Hide details in view; the bar under 40%.
      const text = page.locator(TEXT);
      expect(await text.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible');
      expect(await text.evaluate((el) => getComputedStyle(el).maskImage)).toBe('none');
      expect((await page.locator(FOOTER).boundingBox())!.height).toBeLessThanOrEqual(viewport.height * 0.4 + 1);
      for (const n of ['Hide details', 'Save', 'Cancel changes']) {
        const bb = (await page.getByRole('button', { name: n }).boundingBox())!;
        expect(bb.y + bb.height).toBeLessThanOrEqual(viewport.height + 0.5);
      }
    });
  }
});

test.describe('the mode follows the visual viewport (virtual keyboard)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('the same message expands in the bar, and goes to the dialog when the keyboard leaves less than it needs', async ({ page }) => {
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
    await open(page, MESSAGES.medium);
    const show = page.getByRole('button', { name: 'Show details' });
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard(300));
    await expect(show).toHaveAttribute('aria-haspopup', 'dialog');
    await page.evaluate(() => (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard(0));
    await expect(show).toHaveAttribute('aria-expanded', 'false');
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

  test('the error text is no wider than about 80 characters', async ({ page }) => {
    await open(page, MESSAGES.veryLong);
    const r = await page.locator(TEXT).evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;width:80ch;visibility:hidden';
      el.appendChild(probe);
      const limit = probe.getBoundingClientRect().width;
      probe.remove();
      return { width: el.getBoundingClientRect().width, limit };
    });
    expect(r.width).toBeLessThanOrEqual(r.limit + 1);
  });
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
      ['no message', { message: '' }, 'region'],
    ] as const) {
      test(`${expanded ? 'expanded' : 'collapsed'}: ${name}`, async ({ page }) => {
        await open(page, MESSAGES.long);
        if (expanded) await page.getByRole('button', { name: 'Show details' }).click();
        await page
          .getByRole('button', {
            name: expanded ? 'Hide details' : 'Show details',
          })
          .focus();
        await setArgs(page, args);
        await expect(page.getByRole('button', { name: /details/ })).toHaveCount(0);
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
            probe.style.color = 'var(--color-rop-primary)';
            document.body.append(probe);
            const primary = getComputedStyle(probe).color;
            probe.remove();
            const cs = getComputedStyle(el);
            return {
              visible: el.matches(':focus-visible'),
              color: cs.outlineColor,
              width: cs.outlineWidth,
              offset: cs.outlineOffset,
              primary,
            };
          });
          expect(ring.visible).toBe(true);
          expect(ring.width).toBe('2px');
          expect(ring.offset).toBe('-2px');
          expect(ring.color).toBe(ring.primary);
        }
      });
    }
  }
});

test.describe('the details control on a coarse pointer does not take the text', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  for (const expanded of [false, true]) {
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

for (const width of [768, 1280, 1440]) {
  test.describe(`expanded details from 640px keep room under the actions (${width}px)`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('as much space under Save and Cancel as at rest', async ({ page }) => {
      const under = () =>
        page.evaluate(() => {
          const f = document.querySelector('[data-object-page-footer]')!.getBoundingClientRect();
          const b = document.querySelector('[data-object-page-footer-actions] button')!.getBoundingClientRect();
          return f.bottom - b.bottom;
        });
      await open(page, MESSAGES.none);
      const rest = await under();
      await open(page, MESSAGES.medium);
      await page.getByRole('button', { name: 'Show details' }).click();
      expect(Math.abs((await under()) - rest)).toBeLessThanOrEqual(1);
    });
  });
}

for (const width of [768, 1280]) {
  test.describe(`expanded: Hide details lines up with Save and Cancel (${width}px)`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('the vertical centres are within 1px', async ({ page }) => {
      await open(page, MESSAGES.medium);
      await page.getByRole('button', { name: 'Show details' }).click();
      const c = (name: string) =>
        page.getByRole('button', { name }).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        });
      expect(Math.abs((await c('Hide details')) - (await c('Save')))).toBeLessThanOrEqual(1);
    });
  });
}

// The details control starts where the text it controls starts (the icon and its gap), closed and open.
test.describe('the details control lines up with the text (phone)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  for (const expanded of [false, true]) {
    test(expanded ? 'open' : 'closed', async ({ page }) => {
      await open(page, MESSAGES.medium);
      if (expanded) await page.getByRole('button', { name: 'Show details' }).click();
      const left = await page.evaluate((textSel) => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('[data-object-page-footer-details]')!);
        return { control: range.getBoundingClientRect().left, text: document.querySelector(textSel)!.getBoundingClientRect().left };
      }, TEXT);
      expect(Math.abs(left.control - left.text)).toBeLessThanOrEqual(1);
    });
  }
});

