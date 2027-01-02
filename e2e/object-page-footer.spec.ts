import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `floorplans-object-page-footer--${name}`;
const SCROLLER = '[data-object-page-scroller]';
const FOOTER = '[data-object-page-footer]';

type KeyboardWindow = { __setKeyboard: (px: number) => void };

/** JS `click()` does not move the focus: the way to toggle the footer without disturbing what has it. */
const jsClick = (page: Page, name: string) =>
  page.evaluate((n) => {
    const button = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === n);
    if (!button) throw new Error(`no button "${n}"`);
    button.click();
  }, name);

const activeInFooter = (page: Page) => page.evaluate((sel) => !!document.activeElement?.closest(sel), FOOTER);

test.describe('Floorplans/Object Page/Footer', () => {
  test.use({ viewport: { width: 1024, height: 700 } });

  test('the play function passes (reserved space, Save, focus on the header title)', async ({ page }) => {
    await expectPlayToPass(page, STORY('playground'));
  });

  test('the form flow keeps the field error on the field and the focus on the invalid field', async ({ page }) => {
    await expectPlayToPass(page, STORY('form-flow'));
  });

  test('sits in the bottom slot, outside the scroller, below it', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'visible:!true');
    const geometry = await page.evaluate(
      ([scrollerSel, footerSel]) => {
        const scroller = document.querySelector(scrollerSel!)!;
        const footer = document.querySelector(footerSel!)!;
        return {
          inside: scroller.contains(footer),
          scrollerBottom: scroller.getBoundingClientRect().bottom,
          footerTop: footer.getBoundingClientRect().top,
          footerBottom: footer.getBoundingClientRect().bottom,
          innerHeight: window.innerHeight,
        };
      },
      [SCROLLER, FOOTER],
    );
    expect(geometry.inside).toBe(false);
    expect(Math.abs(geometry.footerTop - geometry.scrollerBottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.footerBottom - geometry.innerHeight)).toBeLessThanOrEqual(1);
  });

  test('showing and hiding it (also in quick succession) moves nothing: scroller height, scrollTop, focused field', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const scroller = page.locator(SCROLLER);
    const field = page.getByRole('textbox', { name: 'Internal notes' });
    await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await field.focus();
    const measure = async () => ({
      clientHeight: await scroller.evaluate((el) => el.clientHeight),
      scrollTop: await scroller.evaluate((el) => el.scrollTop),
      top: await field.evaluate((el) => el.getBoundingClientRect().top),
      footerHeight: await page.locator(FOOTER).evaluate((el) => el.getBoundingClientRect().height),
    });
    const hidden = await measure();
    // The declared height of the actions row (3.5rem = 56px at the default font size) plus the 1px border,
    // there from the first render although hidden.
    expect(hidden.footerHeight).toBe(57);

    await jsClick(page, 'Edit');
    await expect(page.getByRole('region', { name: 'Save actions' })).toBeVisible();
    const shown = await measure();
    for (const key of ['clientHeight', 'scrollTop', 'top', 'footerHeight'] as const) {
      expect(Math.abs(shown[key] - hidden[key]), key).toBeLessThanOrEqual(1);
    }
    await expect(field).toBeFocused();

    for (let i = 0; i < 4; i++) {
      await jsClick(page, 'Cancel changes');
      await jsClick(page, 'Edit');
    }
    await jsClick(page, 'Cancel changes');
    const end = await measure();
    for (const key of ['clientHeight', 'scrollTop', 'top', 'footerHeight'] as const) {
      expect(Math.abs(end[key] - hidden[key]), key).toBeLessThanOrEqual(1);
    }
    await expect(field).toBeFocused();
  });

  test('hidden: not reachable with Tab, not clickable, out of the accessibility tree', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await expect(page.getByRole('region', { name: 'Save actions' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
    expect(await page.locator(FOOTER).evaluate((el) => el.hasAttribute('inert'))).toBe(true);

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await activeInFooter(page)).toBe(false);
    }
    // Nothing of the footer sits under the point where "Save" will be.
    const hit = await page.evaluate((sel) => {
      const footer = document.querySelector(sel)!.getBoundingClientRect();
      const el = document.elementFromPoint(footer.right - 24 - 16, footer.top + footer.height / 2);
      return !!el?.closest('button');
    }, FOOTER);
    expect(hit).toBe(false);
  });

  test('visible: a region with the actions, reachable with Tab, aligned to the end', async ({ page }) => {
    await gotoStory(page, STORY('with-actions'));
    const region = page.getByRole('region', { name: 'Save actions' });
    await expect(region).toBeVisible();
    const save = region.getByRole('button', { name: 'Save' });
    await expect(save).toBeVisible();
    const box = await region.boundingBox();
    const cancel = await region.getByRole('button', { name: 'Cancel changes' }).boundingBox();
    expect(Math.abs(box!.x + box!.width - 24 - (cancel!.x + cancel!.width))).toBeLessThanOrEqual(1);
    let reached = false;
    for (let i = 0; i < 12 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await save.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
  });

  test('the focus never ends on <body> when the footer hides with the focus on Save (click and keyboard)', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'visible:!true');
    const save = page.getByRole('button', { name: 'Save' });
    await save.click();
    await expect(page.getByRole('region', { name: 'Save actions' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);

    await jsClick(page, 'Edit');
    await page.getByRole('button', { name: 'Cancel changes' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('a long message stays on one line, keeps the height and shows the full text on hover', async ({ page }) => {
    await gotoStory(page, STORY('with-actions'));
    const plain = await page.locator(FOOTER).boundingBox();
    // The info tone keeps the one truncated line (an error wraps, see object-page-footer-error-details.spec.ts).
    await gotoStory(page, STORY('long-error'), 'messageTone:info');
    const footer = page.locator(FOOTER);
    expect((await footer.boundingBox())!.height).toBe(plain!.height);
    const message = footer.locator('[data-object-page-footer-message]');
    const text = message.getByText(/Save failed/);
    expect(await text.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await text.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(30);
    await text.hover();
    await expect(page.getByRole('tooltip')).toContainText('Reload the page and try again.');
  });

  test('a message given later is announced by the status region that was already there', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'visible:!true;message:');
    const status = page.locator('[data-object-page-footer-message]');
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toBeEmpty();
    const handle = await status.elementHandle();
    // Another story render with a message would remount; instead write it the way React would: through the
    // controls channel, then check the very same node now holds the text.
    await page.evaluate(() => {
      const channel = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } })
        .__STORYBOOK_ADDONS_CHANNEL__;
      const id = (window as unknown as { __STORYBOOK_PREVIEW__: { currentRender: { id: string } } }).__STORYBOOK_PREVIEW__.currentRender.id;
      channel.emit('updateStoryArgs', { storyId: id, updatedArgs: { message: 'Save error' } });
    });
    await expect(status).toContainText('Save error');
    expect(await handle!.evaluate((el, now) => el === now, await status.elementHandle())).toBe(true);
  });

  test('axe: hidden, with actions, with a long error', async ({ page }) => {
    for (const name of ['hidden', 'with-actions', 'long-error']) {
      await gotoStory(page, STORY(name));
      await expectNoA11yViolations(page);
    }
  });

  test('zoom 200%: the actions are not cut and the reserved height follows the font size', async ({ page }) => {
    await gotoStory(page, STORY('with-actions'));
    await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
    const region = page.getByRole('region', { name: 'Save actions' });
    const box = (await region.boundingBox())!;
    expect(box.height).toBe(113);
    for (const name of ['Save', 'Cancel changes']) {
      const b = (await region.getByRole('button', { name }).boundingBox())!;
      expect(b.y).toBeGreaterThanOrEqual(box.y);
      expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height);
    }
  });
});

test.describe('Object Page footer on a narrow screen', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test('no horizontal overflow at 320px; the actions share the row; the bar is as tall as its actions at rest and grows with a message', async ({ page }) => {
    await gotoStory(page, STORY('with-actions'));
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    const region = page.getByRole('region', { name: 'Save actions' });
    const plain = (await region.boundingBox())!;
    const save = (await region.getByRole('button', { name: 'Save' }).boundingBox())!;
    const cancel = (await region.getByRole('button', { name: 'Cancel changes' }).boundingBox())!;
    expect(Math.abs(save.width - cancel.width)).toBeLessThanOrEqual(1);
    expect(cancel.x + cancel.width).toBeLessThanOrEqual(plain.x + plain.width);
    expect(save.x).toBeGreaterThanOrEqual(plain.x);

    await gotoStory(page, STORY('long-error'));
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    const withMessage = (await page.locator(FOOTER).boundingBox())!;
    // Below 640px the message row reserves no height (#789): the bar grows upward with a message.
    expect(withMessage.height).toBeGreaterThan(plain.height);
    // The message sits above the actions.
    const messageBox = (await page.locator('[data-object-page-footer-message]').boundingBox())!;
    const actionsBox = (await page.locator('[data-object-page-footer-actions]').boundingBox())!;
    expect(messageBox.y + messageBox.height).toBeLessThanOrEqual(actionsBox.y + 1);
  });
});

// Keyboard-safe focus (spec §1.10) with the visual viewport replaced by a controllable stand-in
// (same technique as e2e/object-page-layout.spec.ts).
for (const [name, viewport] of [
  ['mobile', { width: 375, height: 667 }],
  ['tablet', { width: 768, height: 1024 }],
] as const) {
  test.describe(`Object Page footer and the virtual keyboard (${name})`, () => {
    test.use({ viewport, hasTouch: true });

    test.beforeEach(async ({ page }) => {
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
        (window as unknown as KeyboardWindow).__setKeyboard = (px) => {
          keyboard = px;
          target.dispatchEvent(new Event('resize'));
        };
      });
    });

    for (const keyboardShare of [0.2, 0.45]) {
      test(`the field of the last section ends above the keyboard and above the footer (keyboard ${keyboardShare * 100}%)`, async ({ page }) => {
        await gotoStory(page, STORY('manual'), 'visible:!true');
        const input = page.getByRole('textbox', { name: 'Internal notes' });
        await page.locator(SCROLLER).evaluate((el) => (el.scrollTop = el.scrollHeight));
        const keyboard = Math.round(viewport.height * keyboardShare);
        await input.focus();
        await page.evaluate((n) => (window as unknown as KeyboardWindow).__setKeyboard(n), keyboard);

        const rects = () =>
          page.evaluate((sel) => {
            const field = document.activeElement!.getBoundingClientRect();
            const footer = document.querySelector(sel)!.getBoundingClientRect();
            return { fieldTop: field.top, fieldBottom: field.bottom, footerTop: footer.top, footerBottom: footer.bottom };
          }, FOOTER);
        const keyboardTop = viewport.height - keyboard;
        await expect.poll(async () => (await rects()).fieldBottom).toBeLessThanOrEqual(keyboardTop);
        const r = await rects();
        expect(r.fieldTop).toBeGreaterThanOrEqual(0);
        // The footer is inside the visible viewport when the keyboard has not reached it: then the field is above it too.
        if (r.footerBottom <= keyboardTop) expect(r.fieldBottom).toBeLessThanOrEqual(r.footerTop);
        // Whatever the keyboard does, the field stays above the footer's top edge (the footer is outside the scroller).
        expect(r.fieldBottom).toBeLessThanOrEqual(r.footerTop + 1);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      });
    }
  });
}

// #1201: actions that do not fit in one row wrap inside the bar; the ones that fit look as before.
test.describe('Object Page footer: actions that do not fit', () => {
  const FIXTURE = 'internal-objectpagefooterfixtures--actions';
  const LONG_MESSAGE = Array.from({ length: 60 }, (_, i) => `word${i + 1}`).join('+');

  const open = async (page: Page, width: number, height: number, args: string, zoom = 1) => {
    await page.setViewportSize({ width, height });
    await gotoStory(page, FIXTURE, args);
    // The text size of the browser: every size of the library is in rem.
    if (zoom !== 1) await page.evaluate((z) => (document.documentElement.style.fontSize = `${16 * z}px`), zoom);
    await settleMotion(page);
  };

  const measure = (page: Page) =>
    page.evaluate(
      async ([footerSel, scrollerSel]) => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const bar = document.querySelector(footerSel!)!;
        await frame();
        await frame();
        const heights: number[] = [];
        for (let i = 0; i < 5; i++) {
          heights.push(bar.getBoundingClientRect().height);
          await frame();
        }
        const rect = (el: Element | Range) => {
          const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
          return { left, right, top, bottom, width, height };
        };
        const splitWords: string[] = [];
        const actions = [...document.querySelector('[data-object-page-footer-actions]')!.children].filter((el) => (el as HTMLElement).offsetWidth > 0);
        for (const action of actions) {
          const walker = document.createTreeWalker(action, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement!.closest('[hidden]')) continue;
            for (const match of node.textContent!.matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) splitWords.push(match[0]);
            }
          }
        }
        const content = actions.map((action) => {
          const range = document.createRange();
          range.selectNodeContents(action);
          return rect(range);
        });
        const text = bar.querySelector('[data-object-page-footer-message] > :last-child');
        return {
          bar: rect(bar),
          heights: [...new Set(heights)],
          actions: actions.map(rect),
          content,
          splitWords,
          text: text ? rect(text) : null,
          details: !!bar.querySelector('[data-object-page-footer-details]'),
          scrollerBottom: document.querySelector(scrollerSel!)!.getBoundingClientRect().bottom,
          sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          viewport: { width: innerWidth, height: innerHeight },
        };
      },
      [FOOTER, SCROLLER],
    );
  type Measured = Awaited<ReturnType<typeof measure>>;

  /** Nothing cut, whole words, no sideways scroll, no overlap, the bar at the bottom with the page right above it. */
  const expectSound = (m: Measured, at: string) => {
    expect(m.heights, `${at}: the bar keeps one height`).toHaveLength(1);
    expect(m.sideways, `${at}: sideways scroll`).toBe(0);
    expect(m.splitWords, `${at}: words broken`).toEqual([]);
    m.actions.forEach((a, i) => {
      expect(a.top, `${at}: action ${i} top`).toBeGreaterThanOrEqual(m.bar.top);
      expect(a.bottom, `${at}: action ${i} bottom`).toBeLessThanOrEqual(m.bar.bottom + 0.5);
      expect(a.left, `${at}: action ${i} left`).toBeGreaterThanOrEqual(m.bar.left);
      expect(a.right, `${at}: action ${i} right`).toBeLessThanOrEqual(m.bar.right + 0.5);
      expect(m.content[i]!.left, `${at}: label ${i} left`).toBeGreaterThanOrEqual(a.left - 1);
      expect(m.content[i]!.right, `${at}: label ${i} right`).toBeLessThanOrEqual(a.right + 1);
      const next = m.actions[i + 1];
      // Visual order = DOM order: the next one is beside or under.
      if (next) expect(next.left >= a.right || next.top >= a.bottom, `${at}: order of ${i} and ${i + 1}`).toBe(true);
      if (m.text) expect(m.text.bottom <= a.top || m.text.right <= a.left, `${at}: message and action ${i}`).toBe(true);
    });
    expect(Math.abs(m.bar.bottom - m.viewport.height), `${at}: bar at the bottom`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.scrollerBottom - m.bar.top), `${at}: page right above the bar`).toBeLessThanOrEqual(1);
  };
  const rows = (m: Measured) => new Set(m.actions.map((a) => Math.round(a.top + a.height / 2))).size;

  // One test for each width: in one, they take most of the time limit in Firefox.
  for (const width of [320, 412, 560]) {
    test(`labels that fit: one row of equal parts below 640px, the bar in its declared height, at ${width}px @engines`, async ({ page }) => {
      for (const [set, count] of [['one', 1], ['two', 2], ['three', 3], ['large', 2]] as const) {
        await open(page, width, 700, `actions:${set}`);
        const m = await measure(page);
        const at = `${set} at ${width}px`;
        expectSound(m, at);
        expect(m.bar.height, at).toBe(57);
        const part = (width - 32 - 8 * (count - 1)) / count;
        for (const a of m.actions) expect(Math.abs(a.width - part), at).toBeLessThanOrEqual(1);
        // Centred in the row, under the 1px border.
        expect(Math.abs(m.actions[0]!.top - m.bar.top - 1 - (m.bar.bottom - m.actions[0]!.bottom)), at).toBeLessThanOrEqual(1);
      }
    });
  }

  test('a label wider than its equal part, in a row that fits: one row, on one line, the others share the rest @engines', async ({ page }) => {
    await open(page, 375, 667, 'actions:long');
    const m = await measure(page);
    expectSound(m, '375px');
    expect(m.bar.height).toBe(57);
    expect(rows(m)).toBe(1);
    expect(m.actions[1]!.width).toBeGreaterThan(m.actions[0]!.width);
    expect(m.actions[1]!.height).toBe(36);
    expect(Math.abs(m.actions[1]!.right - (375 - 16))).toBeLessThanOrEqual(1);
  });

  test('labels that do not fit at 320px: each fills its row, the last action at the bottom; a longer one wraps in its button @engines', async ({ page }) => {
    for (const set of ['long', 'longer']) {
      await open(page, 320, 568, `actions:${set}`);
      const m = await measure(page);
      expectSound(m, set);
      expect(rows(m)).toBe(2);
      for (const a of m.actions) expect(Math.abs(a.width - 288), set).toBeLessThanOrEqual(1);
      expect(m.bar.height).toBeGreaterThan(57);
      expect(m.actions[1]!.height > 36, set).toBe(set === 'longer');
    }
  });

  test('text at 200%: whole words, nothing cut, no sideways scroll @engines', async ({ page }) => {
    for (const [width, height, set] of [
      [320, 568, 'two'],
      [320, 568, 'long'],
      [412, 915, 'three'],
      [667, 375, 'long'],
      [768, 1024, 'five'],
      [1280, 800, 'five'],
    ] as const) {
      await open(page, width, height, `actions:${set}`, 2);
      expectSound(await measure(page), `${set} at ${width}px`);
    }
  });

  test('from 640px without a message: at the end of the bar, wrapped inside it, centred when they fill one row @engines', async ({ page }) => {
    for (const [width, set, count] of [
      [667, 'five', 2],
      [768, 'five', 1],
      // They fit the bar, but not beside the 16px gap of the empty message: that one is a row with no height.
      [760, 'five', 1],
      [1280, 'long', 1],
    ] as const) {
      await open(page, width, 700, `actions:${set}`);
      const m = await measure(page);
      const at = `${set} at ${width}px`;
      expectSound(m, at);
      expect(rows(m), at).toBe(count);
      expect(Math.abs(m.actions.at(-1)!.right - (width - 24)), at).toBeLessThanOrEqual(1);
      if (count === 1) expect(m.bar.height, at).toBe(57);
      const above = Math.min(...m.actions.map((a) => a.top)) - m.bar.top - 1;
      const below = m.bar.bottom - Math.max(...m.actions.map((a) => a.bottom));
      expect(Math.abs(above - below), at).toBeLessThanOrEqual(1);
    }
  });

  test('from 640px with a message: beside the actions while it stays readable, otherwise above them on the whole bar @engines', async ({ page }) => {
    for (const [width, set, message, tone, above] of [
      [667, 'three', '3+invalid+fields', 'error', false],
      [768, 'long', '3+invalid+fields', 'error', false],
      [667, 'long', LONG_MESSAGE, 'error', false],
      [768, 'three', LONG_MESSAGE, 'info', false],
      [768, 'five', '3+invalid+fields', 'error', true],
      [768, 'five', LONG_MESSAGE, 'error', true],
      [768, 'five', LONG_MESSAGE, 'info', true],
      [768, 'three', LONG_MESSAGE, 'warning', false],
      [768, 'five', LONG_MESSAGE, 'warning', true],
      [667, 'longer', LONG_MESSAGE, 'error', true],
    ] as const) {
      await open(page, width, 700, `actions:${set};messageTone:${tone};message:${message}`);
      const m = await measure(page);
      const at = `${set}, ${tone} ${message.slice(0, 9)} at ${width}px`;
      expectSound(m, at);
      expect(m.text!.bottom <= Math.min(...m.actions.map((a) => a.top)), at).toBe(above);
      expect(Math.abs(m.actions.at(-1)!.right - (width - 24)), at).toBeLessThanOrEqual(1);
      if (!above) expect(m.bar.height, at).toBe(57);
      // On a row of its own the message keeps the same distance from the edge as the actions: 6px under the border.
      else expect(m.text!.top - m.bar.top, at).toBeCloseTo(7, 0);
      if (message === LONG_MESSAGE) {
        expect(m.details, at).toBe(tone === 'error');
        expect(m.text!.width, at).toBeGreaterThan(above ? width * 0.6 : 130);
      }
    }
  });

  for (const widths of [[640, 768], [1024, 1280], [1536]]) {
    test(`from 640px an action made full width for the phone takes its natural width, on the one row, at ${widths.join(' and ')}px @engines`, async ({ page }) => {
      for (const width of widths) {
        await open(page, width, 700, 'actions:long');
        const natural = (await measure(page)).actions.map((a) => a.width);
        await open(page, width, 700, 'actions:full');
        const m = await measure(page);
        expectSound(m, `${width}px`);
        expect(rows(m), `${width}px`).toBe(1);
        expect(m.bar.height, `${width}px`).toBe(57);
        expect(m.actions.map((a) => a.width), `${width}px`).toEqual(natural);
      }
    });
  }

  /** The class of the application on every action, in place of the one before. */
  const withClass = (page: Page, className: string) =>
    page.locator('[data-object-page-footer-actions] > *').evaluateAll((actions, added) => {
      for (const action of actions) {
        const own = ((action as HTMLElement).dataset.own ??= action.getAttribute('class')!);
        action.setAttribute('class', `${own} ${added}`);
      }
    }, className);

  test('from 640px `w-full` is the label wide, whatever width stands beside it; a `max-w-*` still counts @engines', async ({ page }) => {
    for (const width of [640, 1536]) {
      await open(page, width, 700, 'actions:long');
      const natural = (await measure(page)).actions.map((a) => a.width);
      for (const className of ['w-full', 'w-full md:w-auto', 'w-full md:w-40', 'w-full 3xl:w-40', '!w-full', 'w-full!', 'w-full max-w-40']) {
        await withClass(page, className);
        const m = await measure(page);
        const at = `${className} at ${width}px`;
        expectSound(m, at);
        expect(rows(m), at).toBe(1);
        const capped = className === 'w-full max-w-40';
        // The capped label takes two lines in its button, taller than the declared height holds.
        expect(m.bar.height, at).toBe(capped ? 69 : 57);
        expect(m.actions.map((a) => a.width), at).toEqual(capped ? [natural[0], 160] : natural);
      }
    }
  });

  test('from 640px a full width action with a label wider than the bar wraps inside it @engines', async ({ page }) => {
    await open(page, 640, 700, 'actions:fullLonger', 2);
    expectSound(await measure(page), '640px, text at 200%');
  });

  test('from 640px a width without `w-full` stays; beside `w-full` it gives way @engines', async ({ page }) => {
    await open(page, 1280, 700, 'actions:two');
    const natural = (await measure(page)).actions.map((a) => a.width);
    await open(page, 1280, 700, 'actions:fullPhoneOnly');
    const phoneOnly = await measure(page);
    expect(phoneOnly.bar.height).toBe(57);
    expect(phoneOnly.actions.map((a) => a.width)).toEqual(natural);
    await open(page, 1280, 700, 'actions:fixed');
    const fixed = await measure(page);
    expect(fixed.bar.height).toBe(57);
    expect(fixed.actions.map((a) => a.width)).toEqual([160, 128]);
    // Classes with `w-full` in their name that are not it.
    for (const width of [640, 1536]) {
      await open(page, width, 700, 'actions:two');
      for (const className of ['w-40', 'w-40 max-w-full', 'w-40 max-sm:w-full']) {
        await withClass(page, className);
        const m = await measure(page);
        expect(m.bar.height, `${className} at ${width}px`).toBe(57);
        expect(m.actions.map((a) => a.width), `${className} at ${width}px`).toEqual([160, 160]);
      }
    }
    // Below 640px the bar shares the row between them.
    await open(page, 412, 700, 'actions:two');
    await withClass(page, 'w-40');
    for (const a of (await measure(page)).actions) expect(Math.abs(a.width - (412 - 40) / 2)).toBeLessThanOrEqual(1);
  });

  test('from 640px a child that truncates its own text stays inside the bar @engines', async ({ page }) => {
    for (const width of [640, 768]) {
      await open(page, width, 700, 'actions:truncated');
      const m = await measure(page);
      expect(m.sideways, `${width}px`).toBe(0);
      // Both edges: at the end of the bar, what does not fit comes out of its start.
      for (const a of m.actions) {
        expect(a.left, `${width}px`).toBeGreaterThanOrEqual(24 - 0.5);
        expect(a.right, `${width}px`).toBeLessThanOrEqual(width - 24 + 0.5);
      }
    }
  });

  test('from 640px the message stays beside the actions while it keeps 17rem, and goes above them with less', async ({ page }) => {
    await open(page, 1280, 700, 'actions:five');
    const { actions } = await measure(page);
    // The padding of the bar, the actions with their gaps and the gap to the message: what is left is its room.
    const taken = 48 + actions.reduce((sum, a) => sum + a.width, 0) + 8 * (actions.length - 1) + 16;
    for (const tone of ['info', 'warning', 'error']) {
      for (const [room, above] of [[268, true], [276, false]] as const) {
        const width = Math.round(taken + room);
        await open(page, width, 700, `actions:five;messageTone:${tone};message:${LONG_MESSAGE}`);
        const m = await measure(page);
        expect(m.text!.bottom <= Math.min(...m.actions.map((a) => a.top)), `${tone}, ${room}px of room`).toBe(above);
      }
    }
  });

  // One line in every tone but `error`: the tone changes no height. Below 640px a message gives its row a height
  // (without one the row has none), from 640px the bar is the same with no message too.
  test('no message, info, success and warning, short and long: one height of the bar @engines', async ({ page }) => {
    for (const width of [375, 768, 1280]) {
      await open(page, width, 700, 'actions:two');
      const resting = (await measure(page)).bar.height;
      const heights = new Set<number>();
      for (const tone of ['info', 'success', 'warning']) {
        for (const message of ['Saved', LONG_MESSAGE]) {
          await open(page, width, 700, `actions:two;messageTone:${tone};message:${message}`);
          heights.add((await measure(page)).bar.height);
        }
      }
      expect(heights.size, `${width}px: ${[...heights]}`).toBe(1);
      if (width >= 640) expect([...heights], `${width}px`).toEqual([resting]);
    }
  });

  test('"Show details" never makes the message change row again: one height at every width', async ({ page }) => {
    await open(page, 640, 700, `actions:long;message:${LONG_MESSAGE.split('+').slice(0, 14).join('+')}`);
    for (let width = 640; width <= 860; width += 10) {
      await page.setViewportSize({ width, height: 700 });
      expectSound(await measure(page), `${width}px`);
    }
  });

  test('hidden, it keeps the room of its wrapped actions', async ({ page }) => {
    await open(page, 320, 568, 'actions:long');
    const shown = await measure(page);
    await open(page, 320, 568, 'actions:long;visible:!false');
    await expect(page.getByRole('region', { name: 'Save actions' })).toHaveCount(0);
    const hidden = await measure(page);
    expect(hidden.bar).toEqual(shown.bar);
    expect(hidden.actions).toEqual(shown.actions);
  });

  test('Tab follows the rows, and the last field, focused, ends above the grown bar', async ({ page }) => {
    await open(page, 320, 568, 'actions:long');
    const field = page.getByRole('textbox', { name: 'Last field' });
    await field.focus();
    const bottom = await field.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThanOrEqual((await measure(page)).bar.top);
    await page.getByRole('button', { name: 'Reject' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Approve and schedule payment' })).toBeFocused();
    await expectNoA11yViolations(page);
  });

  test('links, a reason, an icon-only action: the icon keeps its size, the others fill the rows @engines', async ({ page }) => {
    for (const width of [320, 412, 768]) {
      await open(page, width, 700, 'actions:mixed');
      const m = await measure(page);
      expectSound(m, `${width}px`);
      expect(m.actions).toHaveLength(4);
      expect([m.actions[2]!.width, m.actions[2]!.height], `${width}px`).toEqual([36, 36]);
    }
  });

  test('right to left, a border-box reset, a taller declared height and print keep the same rules @engines', async ({ page }) => {
    await open(page, 667, 700, 'actions:five');
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    const rtl = await measure(page);
    expect(rtl.sideways).toBe(0);
    expect(Math.abs(rtl.actions.at(-1)!.left - 24)).toBeLessThanOrEqual(1);
    expect(rtl.actions[1]!.right).toBeLessThanOrEqual(rtl.actions[0]!.left);

    await open(page, 320, 568, 'actions:long');
    await page.addStyleTag({ content: '*, ::before, ::after { box-sizing: border-box; }' });
    expectSound(await measure(page), 'border-box');
    await page.setViewportSize({ width: 1280, height: 800 });
    // The declared height holds the border too under that reset.
    expect((await measure(page)).bar.height).toBe(56);

    for (const width of [412, 1280]) {
      await open(page, width, 700, 'actions:two');
      await page.locator(FOOTER).evaluate((el) => (el as HTMLElement).style.setProperty('--rop-object-page-footer-height', '5rem'));
      expect((await measure(page)).bar.height).toBe(81);
    }

    await open(page, 320, 568, 'actions:long');
    const screen = await measure(page);
    await page.emulateMedia({ media: 'print' });
    const print = await measure(page);
    expect(print.bar.height).toBe(screen.bar.height);
    expect(print.splitWords).toEqual([]);
  });
});

test.describe('Object Page footer with wrapped actions and the virtual keyboard', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test('the focused field ends above the keyboard, the grown bar counted once', async ({ page }) => {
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
      (window as unknown as KeyboardWindow).__setKeyboard = (px) => {
        keyboard = px;
        target.dispatchEvent(new Event('resize'));
      };
    });
    await gotoStory(page, 'internal-objectpagefooterfixtures--actions', 'actions:long');
    const bar = (await page.locator(FOOTER).boundingBox())!;
    expect(bar.height).toBeGreaterThan(57);
    const field = page.getByRole('textbox', { name: 'Last field' });
    await field.focus();
    await page.evaluate(() => (window as unknown as KeyboardWindow).__setKeyboard(250));
    const gap = () => field.evaluate((el) => 568 - 250 - el.closest('[data-state]')!.getBoundingClientRect().bottom);
    // The Field keeps 8px over the keyboard; with the bar counted twice it would be its height more.
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
    expect(await gap()).toBeLessThan(bar.height / 2);
    expect(await page.evaluate((sel) => document.querySelector(sel)!.getBoundingClientRect().bottom, SCROLLER)).toBeCloseTo(bar.y, 0);
  });
});
