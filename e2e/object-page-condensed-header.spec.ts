import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #791, part 2: a header too tall for 40% of the page is pinned condensed (one row) once its title has scrolled away.
const LAYOUT = (name: string) => `floorplans-object-page-layout--${name}`;
// The documented stories have the decisions in the footer (#1201): these pages keep the actions in the header.
const HEADER = (name: string) => `internal-objectpageheaderfixtures--${name}`;
const RECORD_PAGE = 'floorplans-list-report--server-side-pagination-record-page';
const ORDER = 'showcase-record-editing--sales-order-record-page-manual';
const SCROLLER = '[data-object-page-scroller]';
const END = 1_000_000;

const scroller = (page: Page): Locator => page.locator(SCROLLER);
const header = (page: Page): Locator => page.locator(`${SCROLLER} > :has(h1)`);
const row = (page: Page): Locator => page.locator(`${SCROLLER} > :has(h1) > :nth-child(2)`);
const expectCondensed = (page: Page, condensed = true) =>
  condensed
    ? expect(header(page)).toHaveAttribute('data-object-page-condensed', '')
    : expect(header(page)).not.toHaveAttribute('data-object-page-condensed');
const scrollTo = (page: Page, top: number) => scroller(page).evaluate((el, y) => (el.scrollTop = y), top);
const twoFrames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** What is pinned, in px from the scroller's top edge. */
const state = (page: Page) =>
  scroller(page).evaluate((el) => {
    const head = el.querySelector(':scope > :has(h1)')!;
    const { top } = el.getBoundingClientRect();
    const box = (target: Element | null | undefined) => {
      if (!target) return null;
      const r = target.getBoundingClientRect();
      return { top: r.top - top, bottom: r.bottom - top, left: r.left, right: r.right, middle: (r.top + r.bottom) / 2 - top };
    };
    const h1 = head.querySelector('h1')!;
    return {
      title: box(h1)!,
      cut: h1.scrollWidth > h1.clientWidth,
      status: box(head.querySelector('.rop-op-header-status')),
      back: box(head.querySelector('.rop-op-header-back')),
      subtitle: box(head.querySelector('[data-object-page-subtitle]')),
      actions: box(head.children[1]),
      header: box(head)!,
      bar: box(el.querySelector(':scope > nav')),
      offset: parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset')),
      height: el.clientHeight,
    };
  });

/** The focused control: whole in the scroller, clear of what is pinned (or in it), and hit by a pointer at its centre. */
const focused = (page: Page) =>
  scroller(page).evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
    const active = document.activeElement!;
    const r = active.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const pinned = !!active.closest('[data-object-page-pinned]');
    const line = active.closest('nav ul, [data-object-page-condensed] > :nth-child(2)')?.getBoundingClientRect() ?? box;
    const top = box.top + (pinned ? 0 : parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset')));
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return {
      name: active.textContent || active.id,
      inPage: el.contains(active) && active !== el,
      inBar: !!active.closest('nav'),
      // Firefox gives a Tab stop to what scrolls: the list of the bar, the row of actions.
      scrolls: active.matches('ul') || active.querySelector('button') !== null,
      whole: r.top >= top - 0.5 && r.bottom <= box.bottom + 0.5 && r.left >= line.left - 0.5 && r.right <= line.right + 0.5,
      hit: !!hit && active.contains(hit),
    };
  });

/** What the change of form must not touch: the height of the content, and where the second section is in it. */
const content = (page: Page) =>
  scroller(page).evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    section: Math.round(el.querySelectorAll('section')[1]!.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop),
  }));
const FIRST_ACTION = `${SCROLLER} > :has(h1) > :nth-child(2) button`;
const LONG_TITLE_PAGE = 'title:Record+with+a+name+that+takes+quite+a+few+lines+of+a+phone+as+it+is+the+name+of+the+whole+group;sectionCount:8';
/** Another text in the same element, as React writes it. */
const setText = (page: Page, selector: string, text: string) =>
  page.locator(selector).first().evaluate((el, value) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if ((walker.currentNode as Text).data.trim()) break;
    (walker.currentNode as Text).data = value;
  }, text);
/** As in a browser that has no scroll anchoring. Only Firefox lets a page take the property away. */
const withoutScrollAnchoring = (page: Page) =>
  page.addInitScript(() => {
    for (let proto = Object.getPrototypeOf(document.documentElement.style) as object | null; proto; proto = Object.getPrototypeOf(proto) as object | null) {
      Reflect.deleteProperty(proto, 'overflowAnchor');
    }
  });

test.describe('Object Page: condensed header (#791)', () => {
  for (const [name, story, width, height, condensed] of [
    ['condensed', ORDER, 320, 256, true],
    ['natural', LAYOUT('long-form'), 1280, 230, false],
  ] as const) {
    test(`a header pinned alone, ${name}: the bar scrolls away under it, never over the title and the actions @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, story);
      await expect(header(page)).toHaveAttribute('data-object-page-pinned', 'alone');
      const sweep = () =>
        scroller(page).evaluate(async (el) => {
          const head = el.querySelector(':scope > :has(h1)')!;
          const bar = el.querySelector(':scope > nav')!;
          const { top } = el.getBoundingClientRect();
          const covered: string[] = [];
          let crossed = 0;
          let form = false;
          const gone = Math.ceil(bar.getBoundingClientRect().bottom - top + el.scrollTop) + 8;
          const down = Array.from({ length: Math.ceil(gone / 4) }, (_, i) => i * 4);
          for (const y of [...down, ...down.slice().reverse()]) {
            el.scrollTop = y;
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
            form ||= head.hasAttribute('data-object-page-condensed');
            const b = bar.getBoundingClientRect();
            const h = head.getBoundingClientRect();
            if (b.top < h.bottom - 1 && b.bottom > top) crossed += 1;
            for (const target of [head.querySelector('h1')!, ...head.querySelectorAll(':scope > :nth-child(2) button, .rop-op-header-back')]) {
              const r = target.getBoundingClientRect();
              for (const at of [r.top + 6, (r.top + r.bottom) / 2, r.bottom - 6]) {
                if (at < top) continue;
                const hit = document.elementFromPoint((r.left + r.right) / 2, at);
                // Condensed, the title lets the pointer through to its own control, "Scroll to top" (#1185).
                if (hit?.matches('.rop-op-header-top') && target.matches('h1')) continue;
                if (!hit || !target.contains(hit)) covered.push(`${y}: ${target.textContent} at ${Math.round(at - top)} is under ${hit?.textContent?.slice(0, 20)}`);
              }
            }
          }
          return { covered, crossed, form };
        });
      const run = await sweep();
      expect(run.covered).toEqual([]);
      expect(run.form).toBe(condensed);
      expect(run.crossed, 'the bar has crossed the header').toBeGreaterThan(5);
      // The way back, or the first action of a header without one.
      const control = page.locator(`.rop-op-header-back, ${FIRST_ACTION}`).first();
      await control.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      expect((await sweep()).covered, 'with the focus on a control').toEqual([]);
      await expect(control).toBeFocused();
    });
  }

  test('a menu opened from the status of a phone stays at its trigger, which stays in view, and gives the focus back @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'internal-objectpageheaderfixtures--menu-in-status');
    await scrollTo(page, END);
    await expectCondensed(page);
    const trigger = header(page).locator('[aria-haspopup=menu]');
    const width = async () => (await state(page)).status!.right - (await state(page)).status!.left;
    expect(await width()).toBeLessThanOrEqual(1);
    await row(page).getByRole('button').first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(trigger).toBeFocused();
    const at = (await trigger.boundingBox())!;
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Approve' })).toBeFocused();
    await expectCondensed(page);
    expect(await width()).toBeGreaterThan(30);
    expect(await trigger.boundingBox()).toEqual(at);
    await expect
      .poll(async () => {
        const box = (await menu.boundingBox())!;
        return Math.abs(box.x - at.x) <= 2 && box.y >= at.y + at.height - 1 && box.y <= at.y + at.height + 12;
      })
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await trigger.boundingBox()).toEqual(at);
    // A disclosure left open in it is not a menu: the title has the room again once the focus is elsewhere.
    await page.keyboard.press('Tab');
    expect(await width()).toBeLessThanOrEqual(1);
    await trigger.evaluate((el) => {
      el.removeAttribute('aria-haspopup');
      el.setAttribute('aria-expanded', 'true');
    });
    expect(await width()).toBeLessThanOrEqual(1);
  });

  for (const [name, role] of [
    ['select', 'combobox'],
    ['multi-select', 'combobox'],
    ['combobox', 'combobox'],
    ['date-picker', 'button'],
    ['dialog', 'button'],
  ] as const) {
    test(`a ${name} opened from the status of a phone: its trigger stays in view, where it was @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await gotoStory(page, `internal-objectpageheaderfixtures--${name}-in-status`);
      await scrollTo(page, END);
      await expectCondensed(page);
      const trigger = header(page).locator('.rop-op-header-status').getByRole(role, { includeHidden: true }).first();
      const width = async () => (await state(page)).status!.right - (await state(page)).status!.left;
      expect(await width()).toBeLessThanOrEqual(1);
      await trigger.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      const at = (await trigger.boundingBox())!;
      // Whole in the row, also one taller than the title (a multi-select with a value).
      expect((await state(page)).status!.top).toBeGreaterThanOrEqual(0);
      await page.keyboard.press(role === 'combobox' && name !== 'select' ? 'ArrowDown' : 'Enter');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await twoFrames(page);
      await expectCondensed(page);
      expect(await width()).toBeGreaterThan(30);
      expect(await trigger.boundingBox()).toEqual(at);
      await page.keyboard.press('Escape');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      // A dialog gives the focus back after its exit animation: a focus moved before that would be taken back.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(trigger).toBeFocused();
      // Closed and with the focus elsewhere, the title has the room again.
      await row(page).getByRole('button').first().focus();
      expect(await width()).toBeLessThanOrEqual(1);
    });
  }

  for (const [width, height, zoom] of [
    [320, 500, 100],
    [320, 800, 200],
    [375, 800, 200],
  ] as const) {
    test(`a control focused in the status has room at ${width}px with text at ${zoom}%, and so has the title @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, 'internal-objectpageheaderfixtures--menu-in-status');
      await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), zoom);
      await scrollTo(page, END);
      await expectCondensed(page);
      await header(page).locator('[aria-haspopup=menu]').evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      const s = await state(page);
      const [title, status] = [s.title, s.status!].map((part) => part.right - part.left) as [number, number];
      expect(status).toBeGreaterThanOrEqual(48);
      expect(title).toBeGreaterThanOrEqual(40);
      expect(s.status!.right).toBeLessThanOrEqual(s.actions!.left);
    });
  }

  for (const [name, story, width, height] of [
    ['natural', LAYOUT('long-form'), 1280, 800],
    ['condensed', HEADER('two-actions'), 375, 667],
  ] as const) {
    test(`${name} header and bar pinned: content with a level of its own passes under both @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, story);
      const run = await scroller(page).evaluate(async (el) => {
        let condensed = false;
        for (const body of el.querySelectorAll<HTMLElement>(':scope > section > *')) Object.assign(body.style, { position: 'relative', zIndex: '5' });
        const bar = el.querySelector(':scope > nav')!;
        const head = el.querySelector(':scope > :has(h1)')!;
        const covered: string[] = [];
        let under = 0;
        for (let y = 0; y < Math.min(1200, el.scrollHeight - el.clientHeight); y += 12) {
          el.scrollTop = y;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
          condensed ||= head.hasAttribute('data-object-page-condensed');
          const b = bar.getBoundingClientRect();
          if ([...el.querySelectorAll(':scope > section > *')].some((body) => body.getBoundingClientRect().top < b.bottom && body.getBoundingClientRect().bottom > b.top)) under += 1;
          for (const [part, box] of [[bar, b], [head, head.querySelector('h1')!.getBoundingClientRect()]] as const) {
            const at = (box.top + box.bottom) / 2;
            if (at < el.getBoundingClientRect().top) continue;
            if (!part.contains(document.elementFromPoint(box.left + 24, at))) covered.push(`${y}: ${part.tagName}`);
          }
        }
        return { condensed, covered, under, pinned: [head, bar].map((part) => part.getAttribute('data-object-page-pinned')) };
      });
      expect(run.pinned).toEqual(['', '']);
      expect(run.condensed).toBe(name === 'condensed');
      expect(run.under, 'the content has passed under the bar').toBeGreaterThan(3);
      expect(run.covered).toEqual([]);
    });
  }

  test('condensed: a label that becomes longer makes the row taller, and the action is whole when focused @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, HEADER('two-actions'));
    await scrollTo(page, END);
    await expectCondensed(page);
    // The row overflows already: neither its width nor its height is the content's.
    expect(await row(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const before = (await state(page)).offset;
    await setText(page, FIRST_ACTION, 'Export and tell the supplier why');
    await twoFrames(page);
    await expectCondensed(page);
    expect((await state(page)).offset).toBeGreaterThan(before);
    await scroller(page).evaluate((el) => el.focus({ preventScroll: true }));
    // First the control behind the title, then the actions.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Scroll to top' })).toBeFocused();
    await page.keyboard.press('Tab');
    if ((await focused(page)).scrolls) await page.keyboard.press('Tab');
    expect(await focused(page)).toMatchObject({ name: 'Export and tell the supplier why', whole: true, hit: true });
    const cut = await page.locator(FIRST_ACTION).first().evaluate((el) => {
      const [button, line] = [el.getBoundingClientRect(), el.closest('[data-object-page-condensed] > *')!.getBoundingClientRect()];
      return Math.max(line.top - button.top, button.bottom - line.bottom);
    });
    expect(cut).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  for (const change of ['a longer title', 'a shorter title', 'one more action'] as const) {
    test(`condensed: after ${change} nothing moves; then the page is as tall as its natural form, so the switch moves nothing @engines`, async ({ page }) => {
      if (change === 'one more action') {
        // A row that overflows already: one more action does not change its size.
        await page.setViewportSize({ width: 320, height: 640 });
        await gotoStory(page, HEADER('two-actions'));
      } else {
        await page.setViewportSize({ width: 375, height: 600 });
        await gotoStory(page, HEADER('changing-header'), LONG_TITLE_PAGE);
      }
      await scrollTo(page, END);
      await expectCondensed(page);
      const before = await content(page);
      if (change === 'one more action') {
        expect(await row(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
        await row(page).evaluate((el) => {
          const button = el.querySelector('button')!.cloneNode(true) as HTMLElement;
          button.textContent = 'Request more information';
          el.append(button);
        });
      } else {
        await setText(
          page,
          `${SCROLLER} h1`,
          change === 'a longer title'
            ? 'Record with another name, longer than the first one, that takes many more lines of a phone than the name it had before, and then some more words to be sure'
            : 'Record 42',
        );
      }
      await twoFrames(page);
      expect(await content(page), 'nothing moves while it is condensed').toEqual(before);
      // Natural, with its new height, and condensed again: the page is as tall in both forms.
      await scrollTo(page, 0);
      await expectCondensed(page, false);
      await twoFrames(page);
      const top = await content(page);
      expect(top.scrollHeight - before.scrollHeight, 'the height follows the content')[change === 'a shorter title' ? 'toBeLessThan' : 'toBeGreaterThan'](0);
      if (change === 'a shorter title') return;
      await scrollTo(page, END);
      await expectCondensed(page);
      const after = await content(page);
      expect(after.scrollHeight).toBe(top.scrollHeight);
      expect(Math.abs(top.section - after.section)).toBeLessThanOrEqual(1);
    });
  }

  const LONGER = 'Record with another name, longer than the first one, that takes many more lines of a phone than the name it had before, and then some more words to be sure';
  for (const [name, title, anchoring] of [
    ['longer', LONGER, true],
    ['shorter', 'Record 42 is a name that takes only a few of the lines it had', true],
    ['so short that the whole header fits', 'Record 42', true],
    ['longer, without scroll anchoring', LONGER, false],
    ['shorter, without scroll anchoring', 'Record 42 is a name that takes only a few of the lines it had', false],
  ] as const) {
    test(`condensed, a title ${name}: the content stays where it is while the page is scrolled back, and the title is whole @engines`, async ({ page }) => {
      if (!anchoring) await withoutScrollAnchoring(page);
      // On a phone a header with its actions below the title is never pinned whole: a low, wider window for that one.
      await page.setViewportSize(title === 'Record 42' ? { width: 700, height: 300 } : { width: 375, height: 600 });
      await gotoStory(page, HEADER('changing-header'), LONG_TITLE_PAGE);
      if (!anchoring) {
        test.skip(await page.evaluate(() => 'overflowAnchor' in document.documentElement.style), 'this engine does not let the property go');
        await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
      }
      await scrollTo(page, END);
      await expectCondensed(page);
      await setText(page, `${SCROLLER} h1`, title);
      await twoFrames(page);
      const run = await scroller(page).evaluate(async (el) => {
        const head = el.querySelector(':scope > :has(h1)')!;
        const section = el.querySelectorAll('section')[1]!;
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
        const isCondensed = () => head.hasAttribute('data-object-page-condensed');
        el.scrollTop = head.getBoundingClientRect().height + 20;
        await frame();
        const moved: number[] = [];
        let switches = 0;
        let last = isCondensed();
        for (let i = 0; i < 200 && el.scrollTop > 0; i += 1) {
          el.scrollTop -= 7;
          // At the very top nothing can stay where it is.
          const atTop = el.scrollTop === 0;
          const at = section.getBoundingClientRect().top;
          await frame();
          if (!atTop && Math.abs(section.getBoundingClientRect().top - at) > 1) moved.push(section.getBoundingClientRect().top - at);
          if (isCondensed() !== last) switches += 1;
          last = isCondensed();
        }
        return { moved, switches, last, top: el.scrollTop };
      });
      expect(run).toEqual({ moved: [], switches: 1, last: false, top: 0 });
      const s = await state(page);
      expect(s.cut).toBe(false);
      expect(s.title.top).toBeGreaterThanOrEqual(0);
      if (title === 'Record 42') expect(s.offset).toBeGreaterThanOrEqual(s.header.bottom - 24);
    });
  }

  for (const [name, anchoring, smooth] of [
    ['in small steps, without scroll anchoring', 'no property', false],
    ['in small steps, the page moved again in the frame of the measure', 'none', false],
    ['smoothly, with `overflow-anchor: none`', 'none', true],
    ['smoothly', 'auto', true],
  ] as const) {
    test(`condensed, a title one line shorter, still too tall, then back to the top ${name}: natural there, the title is whole @engines`, async ({ page, browserName }) => {
      if (anchoring === 'no property') await withoutScrollAnchoring(page);
      await page.setViewportSize({ width: 375, height: 500 });
      await gotoStory(page, HEADER('changing-header'), LONG_TITLE_PAGE);
      if (anchoring === 'no property') {
        test.skip(await page.evaluate(() => 'overflowAnchor' in document.documentElement.style), 'this engine does not let the property go');
      }
      if (anchoring !== 'auto') await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
      // The story scrolls when it opens.
      await scrollTo(page, 0);
      await expectCondensed(page, false);
      await twoFrames(page);
      const tall = (await state(page)).title;
      const strip = () => header(page).evaluate((el) => el.style.getPropertyValue('--rop-object-page-header-row'));
      const row = await strip();
      // Not from the end: the switch comes while the page is still moving.
      await scrollTo(page, 450);
      await expectCondensed(page);
      await setText(page, `${SCROLLER} h1`, 'Record with a name that takes quite a few lines of a phone as it is the');
      await twoFrames(page);
      await expectCondensed(page);
      const scrolls = await scroller(page).evaluate(async (el, [smoothly, again]) => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
        if (!smoothly) {
          // The next step of a scroll can come between the measure and the next look of the observer: here it always does.
          const head = el.querySelector<HTMLElement>(':scope > :has(h1)')!;
          const reserved = () => head.style.getPropertyValue('--rop-object-page-header-reserved');
          const old = reserved();
          const measured = new MutationObserver(() => {
            if (reserved() === old) return;
            measured.disconnect();
            el.scrollTop -= 40;
          });
          if (again) measured.observe(head, { attributeFilter: ['style'] });
          for (let i = 0; i < 200 && el.scrollTop > 0; i += 1) {
            el.scrollTop -= 7;
            await frame();
          }
          return 1;
        }
        let count = 0;
        while (el.scrollTop > 0 && count < 3) {
          count += 1;
          el.scrollTo({ top: 0, behavior: 'smooth' });
          // Until it rests: the same position for 300ms.
          for (let last = -1, since = performance.now(); performance.now() - since < 300; await frame()) {
            if (el.scrollTop !== last) [last, since] = [el.scrollTop, performance.now()];
          }
        }
        return count;
      }, [smooth, anchoring === 'none'] as const);
      expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(0);
      // The scroll anchoring of WebKit ends a smooth scroll: the next one goes on.
      expect(scrolls).toBeLessThanOrEqual(browserName === 'webkit' && anchoring === 'auto' ? 2 : 1);
      await expectCondensed(page, false);
      await twoFrames(page);
      const s = await state(page);
      expect(s.cut).toBe(false);
      expect(s.title.top).toBeGreaterThanOrEqual(0);
      const lost = tall.bottom - tall.top - (s.title.bottom - s.title.top);
      expect(lost, 'one line less').toBeGreaterThan(20);
      expect(lost, 'one line less').toBeLessThan(45);
      expect([await strip(), s.offset < s.header.bottom - 24], 'still too tall for the cap, with the same row').toEqual([row, true]);
    });
  }

  // The observer reads the pixels of the page, `getBoundingClientRect` those of the screen: for some positions they
  // disagree on whether the header is in view. Not in Firefox, which had no loop: there the test keeps it so.
  for (const css of ['zoom: 0.9', 'transform: scale(0.9)']) {
    test(`a page made smaller by \`${css}\`: at rest nothing is written on the header, wherever the page is, and it is natural at the top @engines`, async ({ page }) => {
      // Made smaller, the page has room for the two actions beside the title at 375px (#1185); at 340px they are below it.
      await page.setViewportSize({ width: 340, height: 500 });
      await gotoStory(page, HEADER('changing-header'), LONG_TITLE_PAGE);
      await page.addStyleTag({ content: `#storybook-root { ${css}; }` });
      await scrollTo(page, 0);
      await twoFrames(page);
      const run = await scroller(page).evaluate(async (el) => {
        const head = el.querySelector<HTMLElement>(':scope > :has(h1)')!;
        const frames = async (count: number) => {
          for (let i = 0; i < count; i += 1) await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        };
        const isCondensed = () => head.hasAttribute('data-object-page-condensed');
        let written = 0;
        new MutationObserver((records) => (written += records.length)).observe(head, { attributes: true });
        const restless: string[] = [];
        const forms = new Set<boolean>();
        const tall = head.offsetHeight;
        // From a header out of view to one half in view: the switch is in between.
        for (let y = tall - 20; y > tall / 2; y -= 2) {
          el.scrollTop = 450;
          await frames(3);
          if (!isCondensed()) restless.push(`${y}: natural at 450`);
          el.scrollTop = y;
          await frames(4);
          written = 0;
          await frames(3);
          if (written) restless.push(`${y}: ${written} written`);
          forms.add(isCondensed());
        }
        el.scrollTop = 0;
        await frames(3);
        return { restless, forms: [...forms], condensedAtTop: isCondensed() };
      });
      expect(run).toEqual({ restless: [], forms: [true, false], condensedAtTop: false });
    });
  }

  test('condensed, a longer title, then a jump to the top of the page: the title is whole there @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await gotoStory(page, HEADER('changing-header'), LONG_TITLE_PAGE);
    for (const title of Array.from({ length: 8 }, (_, i) => `${LONGER} ${'i'.repeat(i * 9)}`)) {
      await scrollTo(page, END);
      await expectCondensed(page);
      await setText(page, `${SCROLLER} h1`, title);
      await scrollTo(page, 0);
      await expectCondensed(page, false);
      await twoFrames(page);
      const s = await state(page);
      expect(s.cut).toBe(false);
      expect(Math.abs(s.header.top)).toBeLessThanOrEqual(0.5);
      expect(s.title.top).toBeGreaterThanOrEqual(0);
      expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(0);
      // Condensed again, it keeps that height.
      const natural = await content(page);
      await scrollTo(page, END);
      await expectCondensed(page);
      expect(await content(page)).toEqual(natural);
    }
  });

  for (const [name, height] of [
    ['a web component that draws itself late', 667],
    ['a web component that draws itself late', 500],
    ['an open disclosure of a group', 667],
    ['a field that grows with the focus', 667],
  ] as const) {
    test(`${name} in the header, ${height}px: at rest the form never changes, wherever the page is @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height });
      await gotoStory(page, HEADER('two-actions'));
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const run = await scroller(page).evaluate(async (el, kind) => {
        const head = el.querySelector(':scope > :has(h1)')!;
        const status = head.querySelector('.rop-op-header-status')!;
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        if (kind.startsWith('a web')) {
          customElements.define(
            'late-button',
            class extends HTMLElement {
              connectedCallback() {
                const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
                queueMicrotask(() => (root.innerHTML = '<span style="display:block;padding:0 12px;border:1px solid;line-height:46px"><slot></slot></span>'));
              }
            },
          );
          for (const label of ['Escalate', 'Archive']) {
            const button = document.createElement('late-button');
            button.textContent = label;
            head.children[1]!.append(button);
          }
        } else if (kind.startsWith('an open')) {
          status.insertAdjacentHTML('beforeend', '<details name="more" open><summary>Waiting</summary>for the<br>second approval</details>');
        } else {
          status.insertAdjacentHTML('beforeend', '<style>#grow { width: 60px; height: 20px } #grow:focus { height: 60px }</style><input id="grow" aria-label="Filter">');
          document.getElementById('grow')!.focus({ preventScroll: true });
        }
        await frame();
        await frame();
        const restless: string[] = [];
        const forms = new Set<boolean>();
        const end = Math.ceil(head.getBoundingClientRect().height);
        for (let y = 0; y <= end; y += 8) {
          el.scrollTop = y;
          for (let i = 0; i < 4; i += 1) await frame();
          const at = `${head.hasAttribute('data-object-page-condensed')} ${el.scrollTop} ${el.scrollHeight}`;
          for (let i = 0; i < 4; i += 1) {
            await frame();
            const now = `${head.hasAttribute('data-object-page-condensed')} ${el.scrollTop} ${el.scrollHeight}`;
            if (now !== at) restless.push(`${y}: ${at} > ${now}`);
          }
          forms.add(head.hasAttribute('data-object-page-condensed'));
        }
        return { restless, forms: [...forms] };
      }, name);
      expect(run).toEqual({ restless: [], forms: [false, true] });
      expect(errors).toEqual([]);
    });
  }

  test('radio buttons in the header keep their choice: when mounted, condensed, measured again and natural again @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'internal-objectpageheaderfixtures--radio-in-status');
    const chosen = () =>
      page.evaluate(() => ['elsewhere', 'around'].map((id) => Object.fromEntries(new FormData(document.getElementById(id) as HTMLFormElement))));
    const expected = [{ priority: 'high' }, { channel: 'high' }];
    await twoFrames(page);
    expect(await chosen()).toEqual(expected);
    await scrollTo(page, END);
    await expectCondensed(page);
    await setText(page, `${SCROLLER} h1`, LONGER);
    await twoFrames(page);
    expect(await chosen()).toEqual(expected);
    await scrollTo(page, 0);
    await expectCondensed(page, false);
    expect(await chosen()).toEqual(expected);
  });

  test('a frame in the header is loaded once @engines', async ({ page }) => {
    let requests = 0;
    await page.route('**/frame-in-header', async (route) => {
      requests += 1;
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Map</title>' });
    });
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    await header(page).locator('.rop-op-header-status').evaluate(
      (el) =>
        new Promise((resolve) => {
          const frame = document.createElement('iframe');
          frame.onload = resolve;
          frame.src = '/frame-in-header';
          frame.style.cssText = 'width: 60px; height: 24px';
          el.append(frame);
        }),
    );
    for (const title of ['Record 1 with a name that takes quite a few lines of a phone, as it is the name of a group', LONGER]) {
      await scrollTo(page, END);
      await expectCondensed(page);
      await setText(page, `${SCROLLER} h1`, title);
      await twoFrames(page);
      await scrollTo(page, 0);
      await expectCondensed(page, false);
    }
    await page.waitForLoadState('networkidle');
    expect(requests).toBe(1);
  });

  test('the phone is turned while the header is condensed, and back: the height is the natural one of each width @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    const portrait = await content(page);
    await page.setViewportSize({ width: 667, height: 375 });
    await twoFrames(page);
    const landscape = await content(page);
    await scrollTo(page, END);
    await expectCondensed(page);
    for (const [width, height, natural] of [
      [375, 667, portrait],
      [667, 375, landscape],
    ] as const) {
      await page.setViewportSize({ width, height });
      await twoFrames(page);
      await expectCondensed(page);
      expect(await content(page)).toEqual(natural);
    }
  });

  // `many-actions` is a short page: with the lower header of a phone (#1185) its title leaves the view only in a window of 640px.
  test('a narrower window with the focus on an action: still condensed, still focused, whole in view @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 640 });
    await gotoStory(page, HEADER('many-actions'));
    await scrollTo(page, END);
    await expectCondensed(page);
    const last = row(page).getByRole('button').last();
    await last.focus();
    await page.setViewportSize({ width: 330, height: 640 });
    await twoFrames(page);
    await expectCondensed(page);
    await expect(last).toBeFocused();
    expect(await focused(page)).toMatchObject({ whole: true, hit: true });
  });

  test('a page hidden and shown again is condensed from its first frame @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    await scrollTo(page, 600);
    await expectCondensed(page);
    const frames = await page.evaluate(async () => {
      const root = document.getElementById('storybook-root')!;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      root.style.display = 'none';
      await frame();
      await frame();
      root.style.display = '';
      const seen: boolean[] = [];
      for (let i = 0; i < 4; i += 1) {
        await frame();
        seen.push(root.querySelector('[data-object-page-scroller] > :has(h1)')!.hasAttribute('data-object-page-condensed'));
      }
      return seen;
    });
    expect(frames).toEqual([true, true, true, true]);
  });

  for (const [story, width, height] of [
    ['many-actions', 375, 640],
    ['two-actions', 320, 640],
  ] as const) {
    test(`condensed header: every action is reachable, ${story}, ${width}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, HEADER(story));
      await scrollTo(page, END);
      await expectCondensed(page);
      const s = await state(page);
      // One row: the parts share a centre line, side by side, in the height that is published; the cap is respected.
      const bar = s.bar!.bottom - s.bar!.top;
      expect(s.offset).toBeLessThanOrEqual(s.height * 0.4);
      for (const part of [s.title, s.actions!]) {
        expect(Math.abs(part.middle - (s.offset - bar) / 2)).toBeLessThanOrEqual(1);
        expect(part.top).toBeGreaterThanOrEqual(0);
        expect(part.bottom).toBeLessThanOrEqual(s.offset - bar);
      }
      expect(s.title.right - s.title.left).toBeGreaterThanOrEqual(128);
      expect(s.title.right).toBeLessThanOrEqual(s.actions!.left);
      expect(s.actions!.right).toBeLessThanOrEqual(width);
      expect(s.subtitle!.bottom, 'the subtitle is out of view').toBeLessThanOrEqual(0);
      expect(s.cut).toBe(true);
      await expect(page.getByRole('heading', { level: 1, name: /^Record .* for the whole group$/ })).toHaveCount(1);

      // Tab through the actions, and back from the first link of the bar.
      const names = await row(page).getByRole('button').allTextContents();
      await scroller(page).evaluate((el) => el.focus({ preventScroll: true }));
      const top = await scroller(page).evaluate((el) => el.scrollTop);
      const press = async (key: string) => {
        await page.keyboard.press(key);
        if ((await focused(page)).scrolls) await page.keyboard.press(key);
      };
      // First the control behind the title, then the actions.
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Scroll to top' })).toBeFocused();
      for (const name of names) {
        await press('Tab');
        expect(await focused(page)).toMatchObject({ name, whole: true, hit: true });
      }
      for (const name of names.slice(0, -1).reverse()) {
        await press('Shift+Tab');
        expect(await focused(page)).toMatchObject({ name, whole: true, hit: true });
      }
      expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(top);
      await expectNoA11yViolations(page);
    });
  }

  for (const [story, status] of [
    [HEADER('two-actions'), 'Pending'],
    ['pro-showcase-record-editing-integrity--sales-order-conflicts', 'Shipped'],
    ['pro-showcase-record-editing-integrity--customer-archived-notice', 'Archived'],
  ] as const) {
    test(`on a phone the condensed title comes before the status, still read by assistive technology: ${story} @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await gotoStory(page, story);
      await expect(header(page)).toContainText(status);
      await scrollTo(page, END);
      await expectCondensed(page);
      const s = await state(page);
      // At least 8rem, or the whole of a shorter title.
      if (s.cut) expect(s.title.right - s.title.left).toBeGreaterThanOrEqual(128);
      expect(s.status!.right - s.status!.left, 'the status takes no room').toBeLessThanOrEqual(1);
      expect(await header(page).ariaSnapshot()).toContain(status);
      // Back at the top of the page it is there for the eye too.
      await scrollTo(page, 0);
      await expectCondensed(page, false);
      const top = await state(page);
      expect(top.status!.right - top.status!.left).toBeGreaterThan(30);
    });
  }

  test('a link in the status is never focused out of sight on a phone @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    await page.getByRole('heading', { level: 1 }).evaluate((el) => {
      const link = document.createElement('a');
      link.href = '#approval';
      link.textContent = 'Approval';
      el.parentElement!.querySelector('.rop-op-header-status')!.replaceChildren(link);
    });
    await scrollTo(page, END);
    await expectCondensed(page);
    const top = await scroller(page).evaluate((el) => el.scrollTop);
    const width = async () => {
      const { status } = await state(page);
      return status!.right - status!.left;
    };
    expect(await width()).toBeLessThanOrEqual(1);
    await row(page).getByRole('button').first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('link', { name: 'Approval' })).toBeFocused();
    expect(await focused(page)).toMatchObject({ whole: true, hit: true });
    expect(await width()).toBeGreaterThan(30);
    const s = await state(page);
    expect(s.title.right - s.title.left).toBeGreaterThanOrEqual(80);
    expect(s.title.right).toBeLessThanOrEqual(s.status!.left);
    expect(s.status!.right).toBeLessThanOrEqual(s.actions!.left);
    expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(top);
    await page.keyboard.press('Tab');
    expect(await width()).toBeLessThanOrEqual(1);
  });

  test('the row of actions scrolls sideways by touch, and keeps its position when the page is measured again', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'touch events are sent through CDP');
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('many-actions'));
    await scrollTo(page, END);
    await expectCondensed(page);
    const box = (await row(page).boundingBox())!;
    const last = row(page).getByRole('button').last();
    const inRow = async () => {
      const [r, b] = [(await row(page).boundingBox())!, (await last.boundingBox())!];
      return b.x >= r.x && b.x + b.width <= r.x + r.width;
    };
    // Swipes to the left inside the row, until the last action is whole in it.
    const cdp = await page.context().newCDPSession(page);
    const point = { x: box.x + box.width - 10, y: box.y + box.height / 2 };
    for (let swipe = 0; swipe < 10 && !(await inRow()); swipe += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      for (const dx of [20, 60, 100, 140]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x - dx }] });
        await twoFrames(page);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await twoFrames(page);
    }
    expect(await inRow()).toBe(true);
    await page.setViewportSize({ width: 375, height: 640 });
    await twoFrames(page);
    await expectCondensed(page);
    expect(await inRow()).toBe(true);
  });

  /** A counter in the status, which changes by itself: another width each time. */
  const count = (page: Page, n: number) => setText(page, `${SCROLLER} .rop-op-header-status`, `Pending ${'1'.repeat(n % 7)}`);
  const rowLeft = (page: Page) => row(page).evaluate((el) => Math.round(el.scrollLeft));

  for (const focus of [false, true]) {
    for (const [cadence, every] of [
      ['at each move', 1],
      ['once in a while', 12],
    ] as const) {
      test(`a drag of the actions is followed to its end while a counter in the status changes ${cadence}${focus ? ', with the focus on an action' : ''}`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'touch events are sent through CDP');
        await page.setViewportSize({ width: 375, height: 667 });
        await gotoStory(page, HEADER('many-actions'));
        await scrollTo(page, END);
        await expectCondensed(page);
        if (focus) await page.locator(FIRST_ACTION).first().evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
        const box = (await row(page).boundingBox())!;
        const point = { x: box.x + box.width - 10, y: box.y + box.height / 2 };
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        for (let i = 1; i <= 40; i += 1) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x - 4 * i }] });
          if (i % every === 0) await count(page, i);
          await twoFrames(page);
        }
        // 160px, less what the browser waits for before it takes the gesture for a scroll.
        const dragged = await rowLeft(page);
        expect(dragged).toBeGreaterThan(130);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await count(page, 3);
        await twoFrames(page);
        expect(await rowLeft(page)).toBeGreaterThanOrEqual(dragged);
      });
    }

    test(`the wheel moves the actions sideways while a counter in the status changes, and they stay there${focus ? ', with the focus on an action' : ''} @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 640 });
      await gotoStory(page, HEADER('many-actions'));
      await scrollTo(page, END);
      await expectCondensed(page);
      if (focus) await page.locator(FIRST_ACTION).first().evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await header(page).evaluate((el) => {
        const text = document.createTreeWalker(el.querySelector('.rop-op-header-status')!, NodeFilter.SHOW_TEXT).nextNode() as Text;
        const log = { ticks: 0, natural: 0 };
        (window as unknown as { __log: typeof log }).__log = log;
        // Natural even for an instant, the row would not be a scroller, and the gesture would end.
        const name = 'data-object-page-condensed';
        new MutationObserver((records) => (log.natural += records.filter((record) => record.oldValue === null).length)).observe(el, { attributeFilter: [name], attributeOldValue: true });
        const tick = () => {
          log.ticks += 1;
          text.data = `Pending ${'1'.repeat(log.ticks % 7)}`;
          requestAnimationFrame(tick);
        };
        tick();
      });
      const log = () => page.evaluate(() => (window as unknown as { __log: { ticks: number; natural: number } }).__log);
      const box = (await row(page).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(150, 0);
      await expect.poll(() => rowLeft(page)).toBe(150);
      const { ticks } = await log();
      await expect.poll(async () => (await log()).ticks).toBeGreaterThan(ticks + 10);
      expect(await rowLeft(page)).toBe(150);
      expect((await log()).natural).toBe(0);
    });
  }

  test('Tab and Shift+Tab: every control of a condensed page is whole and clear @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 500 });
    await gotoStory(page, HEADER('two-actions'));
    await page.getByRole('textbox', { name: 'Internal notes' }).focus();
    await scrollTo(page, END);
    await expectCondensed(page);
    const seen: string[] = [];
    for (const key of ['Shift+Tab', 'Tab']) {
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press(key);
        const f = await focused(page);
        if (!f.inPage) break;
        seen.push(f.name);
        // A link of the bar partly out on the left is the same without this header (see part 1).
        if (!f.inBar && !f.scrolls) expect(f, `${key} ${i}`).toMatchObject({ whole: true, hit: true });
      }
    }
    expect(seen).toEqual(expect.arrayContaining(['Export', 'Archive']));
  });

  test('400% zoom keeps the content readable @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await gotoStory(page, ORDER);
    await page.getByRole('textbox', { name: 'Delivery instructions' }).fill('Ring twice');
    await expect(page.getByRole('region', { name: 'Save actions' })).toBeVisible();
    await scrollTo(page, END);
    await expectCondensed(page);
    const s = await state(page);
    expect(Math.abs(s.title.middle - s.back!.middle)).toBeLessThanOrEqual(1);
    expect(s.bar!.bottom, 'the bar has scrolled away').toBeLessThan(0);
    expect(Math.abs(s.header.bottom - s.offset)).toBeLessThanOrEqual(1);
    expect(s.offset).toBeLessThanOrEqual(s.height * 0.4);
    const back = page.getByRole('button', { name: 'Back to list' });
    expect(
      await back.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
      }),
    ).toBe(true);
    await back.click();
    await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible();
  });

  test('Back to list works at the end of a record page at 320x256 @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await gotoStory(page, RECORD_PAGE);
    await expect(page.getByRole('button', { name: 'Back to list' })).toBeVisible();
    await scrollTo(page, END);
    await expectCondensed(page);
    await page.getByRole('button', { name: 'Back to list' }).click();
    await expect(page.getByRole('table', { name: 'Records' })).toBeVisible();
  });

  test('condensing does not shift or oscillate @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    const run = await scroller(page).evaluate(async (el) => {
      const head = el.querySelector(':scope > :has(h1)')!;
      const section = el.querySelector('section')!;
      const errors: string[] = [];
      window.addEventListener('error', (event) => errors.push(event.message));
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      const isCondensed = () => head.hasAttribute('data-object-page-condensed');
      const inContent = () => section.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const offset = () => el.style.getPropertyValue('--rop-object-page-sticky-offset');
      const rest = { scrollHeight: el.scrollHeight, section: inContent(), offset: offset(), height: head.getBoundingClientRect().height };
      const moved: string[] = [];
      let switches = 0;
      let last = isCondensed();
      const end = Math.ceil(rest.height);
      const down = Array.from({ length: 121 }, (_, i) => end - 120 + i);
      for (const y of [0, ...down, ...down.slice().reverse(), 0]) {
        el.scrollTop = y;
        await frame();
        if (isCondensed() !== last) switches += 1;
        last = isCondensed();
        const now = { scrollHeight: el.scrollHeight, section: inContent(), offset: offset(), height: head.getBoundingClientRect().height };
        if (now.scrollHeight !== rest.scrollHeight || now.offset !== rest.offset || Math.abs(now.section - rest.section) > 1 || Math.abs(now.height - rest.height) > 0.5) {
          moved.push(`${y}: ${JSON.stringify(now)}`);
        }
      }
      return { switches, last, moved, errors, rest };
    });
    expect(run.moved, JSON.stringify(run.rest)).toEqual([]);
    expect(run.errors).toEqual([]);
    expect(run).toMatchObject({ switches: 2, last: false });
  });

  test('focus survives condensing: the same action, whole in view, and back @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 640 });
    await gotoStory(page, HEADER('many-actions'));
    const last = row(page).getByRole('button').last();
    await last.focus();
    await last.evaluate((el) => {
      const log: string[] = [];
      (window as unknown as { __log: string[] }).__log = log;
      for (const type of ['blur', 'focus']) el.addEventListener(type, () => log.push(type));
    });
    await scrollTo(page, END);
    await expectCondensed(page);
    await expect(last).toBeFocused();
    expect(await focused(page)).toMatchObject({ whole: true, hit: true });
    await scrollTo(page, 0);
    await expectCondensed(page, false);
    await expect(last).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { __log: string[] }).__log)).toEqual([]);
  });

  test('an action cut by the top edge, before the header is condensed, comes back whole with Tab @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await gotoStory(page, HEADER('many-actions'));
    await scroller(page).evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    // The first action, half above the edge: placed and focused in the same step, before anything is condensed.
    const first = row(page).getByRole('button').first();
    await scroller(page).evaluate((el) => {
      const button = el.querySelector(':scope > :has(h1) > :nth-child(2) button')!;
      el.scrollTop += button.getBoundingClientRect().top - el.getBoundingClientRect().top + 15;
    });
    await page.keyboard.press('Shift+Tab');
    await expect(first).toBeFocused();
    expect(await focused(page)).toMatchObject({ whole: true, hit: true });
  });

  test('a link of the subtitle, above the edge while the header is condensed, is reached with Tab at the top of the page @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    await page.locator('[data-object-page-subtitle]').evaluate((el) => {
      const button = document.createElement('button');
      button.textContent = 'Customer';
      el.append(button);
    });
    await scrollTo(page, END);
    await expectCondensed(page);
    await row(page).getByRole('button').first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Customer' })).toBeFocused();
    await expectCondensed(page, false);
    expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(0);
    expect(await focused(page)).toMatchObject({ whole: true, hit: true });
  });

  test('condensed: a title typed longer and actions that come and go keep the form and the published height', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    const story = HEADER('changing-header');
    await gotoStory(page, story, LONG_TITLE_PAGE);
    const update = (updatedArgs: Record<string, unknown>) =>
      page.evaluate(
        ([storyId, args]) => {
          const { channel } = (window as unknown as { __STORYBOOK_PREVIEW__: { channel: { emit: (type: string, payload: unknown) => void } } }).__STORYBOOK_PREVIEW__;
          channel.emit('updateStoryArgs', { storyId, updatedArgs: args });
        },
        [story, updatedArgs] as const,
      );
    await scrollTo(page, END);
    await expectCondensed(page);
    const before = await state(page);
    const old = await content(page);
    await update({ title: 'Record with another name, longer than the first one, that takes many more lines of a phone than the name it had before' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Record with another name/);
    await twoFrames(page);
    await expectCondensed(page);
    expect(await state(page)).toMatchObject({ offset: before.offset, title: { top: before.title.top, bottom: before.title.bottom } });
    // The longer title takes its height when the header is natural again: nothing moves meanwhile.
    expect(await content(page)).toEqual(old);
    await update({ showActions: false });
    await expect(page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
    await twoFrames(page);
    await expectCondensed(page);
    const alone = await state(page);
    expect(alone.title.right, 'the title and the status have the whole row').toBeGreaterThan(before.title.right + 60);
    await update({ showActions: true });
    await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
    await twoFrames(page);
    await expectCondensed(page);
    expect((await state(page)).offset).toBe(before.offset);
    // The actions that come and go have it measured again.
    const longer = await content(page);
    expect(longer.scrollHeight).toBeGreaterThan(old.scrollHeight);
    expect(longer.section - old.section).toBe(longer.scrollHeight - old.scrollHeight);
    // The new title is whole at the top of the page.
    await scrollTo(page, 0);
    await expectCondensed(page, false);
    expect(await content(page)).toEqual(longer);
    expect((await state(page)).cut).toBe(false);
  });

  test('from 640px, a header with the actions beside the title is condensed too @engines', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await gotoStory(page, HEADER('two-actions'));
    await scrollTo(page, END);
    await expectCondensed(page);
    const s = await state(page);
    const bar = s.bar!.bottom - s.bar!.top;
    expect(s.offset).toBeLessThanOrEqual(s.height * 0.4);
    for (const part of [s.title, s.actions!]) expect(Math.abs(part.middle - (s.offset - bar) / 2)).toBeLessThanOrEqual(1);
    expect(s.title.right - s.title.left).toBeGreaterThan(250);
    expect(s.status!.right - s.status!.left, 'the status stays in the row').toBeGreaterThan(30);
    expect(s.title.right).toBeLessThanOrEqual(s.status!.left);
    expect(s.status!.right).toBeLessThanOrEqual(s.actions!.left);
  });

  test('right to left: the actions are at the other end and each one is whole when focused @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 640 });
    await gotoStory(page, HEADER('many-actions'));
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    await scrollTo(page, END);
    await expectCondensed(page);
    const s = await state(page);
    expect(s.actions!.right).toBeLessThanOrEqual(s.status!.left);
    for (const button of await row(page).getByRole('button').all()) {
      await button.focus();
      expect(await focused(page)).toMatchObject({ whole: true, hit: true });
    }
  });

  test('print: the natural header, whole, also from a scrolled page @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, HEADER('two-actions'));
    const natural = await state(page);
    await scrollTo(page, END);
    await expectCondensed(page);
    await page.emulateMedia({ media: 'print' });
    await expect.poll(async () => (await state(page)).cut).toBe(false);
    const printed = await state(page);
    const size = (s: typeof printed) => [s.header, s.title, s.status!, s.subtitle!, s.actions!].map((b) => Math.round(b.bottom - b.top));
    expect(size(printed)).toEqual(size(natural));
    expect(printed.subtitle!.top).toBeGreaterThanOrEqual(printed.title.bottom - 8);
    expect(printed.actions!.top).toBeGreaterThanOrEqual(printed.subtitle!.bottom);
  });
});
