import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #1185, part 2b: the way back before the title, and "Scroll to top" behind the title of the condensed row.
const PHONE = 'internal-objectpageheaderfixtures--phone';
const SCROLLER = '[data-object-page-scroller]';
const END = 1_000_000;
const words = (count: number) => Array.from({ length: count }, () => 'Record+name').join('+');
const BACK = 'back:Back+to+list';

const scroller = (page: Page) => page.locator(SCROLLER);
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
    // The area is the layer of the arrow (its insets are from the 36px plate).
    const layer = back && getComputedStyle(back, '::after');
    const target = area && { left: area.left + parseFloat(layer!.left), right: area.right - parseFloat(layer!.right), top: area.top + parseFloat(layer!.top), bottom: area.bottom - parseFloat(layer!.bottom) };
    const line = parseFloat(getComputedStyle(title).lineHeight);
    // Where each line of the text of the title starts and ends.
    const rows = new Map<number, { left: number; right: number }>();
    const texts = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        const row = Math.floor(((r.top + r.bottom) / 2 - title.getBoundingClientRect().top - 4) / line);
        const known = rows.get(row);
        rows.set(row, { left: Math.min(r.left, known?.left ?? r.left), right: Math.max(r.right, known?.right ?? r.right) });
      }
    }
    return {
      header: box(el)!,
      title: box(title)!,
      lines: Math.round((title.getBoundingClientRect().height - 8) / line),
      // The middle of the first line of the title (4px of room above it).
      firstLine: title.getBoundingClientRect().top + 4 + line / 2,
      rows: [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row),
      icon: box(back?.querySelector('svg')),
      flip: back && getComputedStyle(back.querySelector('svg')!).transform,
      arrow: area,
      subtitle: box(el.querySelector('[data-object-page-subtitle]')),
      actions: box(el.children[1]),
      area: target,
      // The corners of the area, a pixel inside (a point is rounded to one).
      corners: target
        ? [target.left + 1, target.right - 1].flatMap((x) =>
            [target.top + 1, target.bottom - 1].map((y) => {
              const hit = document.elementFromPoint(x, y);
              return !!hit && back!.contains(hit);
            }),
          )
        : [],
    };
  });
const ALL = [true, true, true, true];
/** The whole 44px area (88px with text at 200%) is there and takes the pointer. */
const pressable = (s: Awaited<ReturnType<typeof look>>, size = 44) => {
  near(s.area!.right - s.area!.left, size, 0.1);
  near(s.area!.bottom - s.area!.top, size, 0.1);
  expect(s.corners).toEqual(ALL);
};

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
      // On a phone only the first line of the title gives room to the arrow; what is under it starts at the edge.
      const under = width < 640 ? edge : edge + 32;
      for (const css of ['', '*, *::before, *::after { box-sizing: border-box }']) {
        await open(page, width, 800, `${BACK};${args}`);
        if (css) await page.addStyleTag({ content: css });
        await twoFrames(page);
        const short = await look(page);
        near(short.header.height, height, 0.5);
        near(short.arrow!.width, 36, 0.1);
        near(short.icon!.left, edge, 0.5);
        near(short.icon!.width, 20, 0.1);
        pressable(short);
        near(short.rows[0]!.left, edge + 32, 1);
        near(short.subtitle!.left, under, 0.5);
      }
      await open(page, width, 800, `${BACK};${args};title:${words(20)};subtitle:${words(20)}`);
      const long = await look(page);
      expect(long.lines).toBeGreaterThan(1);
      near((long.arrow!.top + long.arrow!.bottom) / 2, long.firstLine, 0.5);
      near(long.rows[0]!.left, edge + 32, 1);
      for (const row of long.rows.slice(1)) near(row.left, under, 1);
      near(long.subtitle!.left, under, 0.5);
      expect(long.subtitle!.right).toBeLessThanOrEqual(width - edge + 0.5);
      pressable(long);
      // A status that wraps under the title starts where its other lines do.
      await open(page, width, 800, `${BACK};${args};title:${words(20)};status:!true`);
      const status = (await header(page).locator('.rop-op-header-status').boundingBox())!;
      expect(status.y).toBeGreaterThan((await look(page)).title.bottom - 8);
      near(status.x, under, 0.5);
    });
  }

  test('right to left: at the other end, and mirrored @engines', async ({ page }) => {
    await open(page, 375, 800, BACK);
    expect((await look(page)).flip).toBe('none');
    await open(page, 375, 800, `${BACK};dir:rtl`);
    const s = await look(page);
    near(s.icon!.right, 375 - 16, 0.5);
    near(s.rows[0]!.right, 375 - 16 - 32, 1);
    expect(s.flip).toBe('matrix(-1, 0, 0, 1, 0, 0)');
    pressable(s);
    // A page left to right in a document right to left.
    await scroller(page).evaluate((el) => {
      document.documentElement.dir = 'rtl';
      el.parentElement!.dir = 'ltr';
    });
    expect((await look(page)).flip).toBe('none');
  });

  // How an application may write the title. `hanging`: a title of text, whose lines after the first start at the edge; with any
  // other element in it every line is beside the arrow.
  const LONG = 'Order 14207 for Riverside Building Supplies, spring delivery to the north warehouse and then to the depot';
  const DRAWING = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>';
  const IMAGE = '<img alt="" width="16" height="16" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">';
  const TITLES: Record<string, [html: (text: string) => string, hanging: boolean]> = {
    'plain text': [(text) => text, true],
    'one word': [(text) => text.replaceAll(/\W/g, ''), true],
    'an icon and a text': [(text) => `${DRAWING} ${text}`, true],
    'an image and a text': [(text) => `${IMAGE} ${text}`, true],
    'a text with line breaks': [(text) => `${text}<br>${text.replaceAll(' ', ' <wbr>')}`, true],
    'a block': [(text) => `<div>${text}</div>`, false],
    'two blocks': [(text) => `<div>${text}</div><div>${text}</div>`, false],
    'a block with an ellipsis': [(text) => `<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${text}</div>`, false],
    'an inline-block': [(text) => `<span style="display:inline-block">${text}</span>`, false],
    'a flex': [(text) => `<div style="display:flex">${text}</div>`, false],
    'an inline-flex with an icon': [(text) => `<span style="display:inline-flex;gap:4px">${DRAWING}<span>${text}</span></span>`, false],
    'a link': [(text) => `<a href="#details">${text}</a>`, false],
    'a link of one word': [(text) => `<a href="#details">${text.replaceAll(/\W/g, '')}</a>`, false],
    'a link after some words': [(text) => `Order <a href="#details">${text}</a>`, false],
    'an inline-block in a link': [(text) => `<a href="#details"><span style="display:inline-block">${text}</span></a>`, false],
  };
  for (const [width, dir] of [[375, ''], [375, ';dir:rtl'], [600, '']] as const) {
    test(`${width}px${dir}: every kind of title is beside the arrow, and a short one takes the lines it takes without it @engines`, async ({ page }) => {
      const cases = Object.entries(TITLES).flatMap(([name, [html, hanging]]) =>
        [false, true].map((long) => ({ name: `${name}, ${long ? 'long' : 'short'}`, html: html(long ? LONG : 'SO-1420'), hanging, long })),
      );
      /** Every title written in the header in turn: its height, how far from the edge its lines start, how near they come to its ends. */
      const titles = async (back: string, size: string) => {
        await open(page, width, 800, `${back}actions:edit;title:Record${dir}`);
        await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
        await twoFrames(page);
        return header(page).evaluate((el, htmls) => {
          const title = el.querySelector('h1')!;
          return htmls.map((html) => {
            title.innerHTML = html;
            const edge = el.querySelector('[data-object-page-subtitle]')!.getBoundingClientRect();
            const rtl = getComputedStyle(el).direction === 'rtl';
            const box = title.getBoundingClientRect();
            const line = parseFloat(getComputedStyle(title).lineHeight);
            const rows: number[] = [];
            let inside = true;
            const texts = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
            while (texts.nextNode()) {
              const range = document.createRange();
              range.selectNodeContents(texts.currentNode);
              for (const r of range.getClientRects()) {
                if (r.width < 1) continue;
                const row = Math.floor(((r.top + r.bottom) / 2 - box.top - 4) / line);
                rows[row] = Math.min(rows[row] ?? Infinity, rtl ? edge.right - r.right : r.left - edge.left);
                inside &&= r.left >= 15 && r.right <= innerWidth - 15;
              }
            }
            const links = [...title.querySelectorAll('a')].flatMap((a) =>
              [...a.getClientRects()].map((r) => a.contains(document.elementFromPoint(r.left + 2, r.top + 1)) && a.contains(document.elementFromPoint(r.right - 2, r.bottom - 2))),
            );
            return { height: box.height, rows: rows.filter((row) => row !== undefined), inside, links };
          });
        }, cases.map(({ html }) => html));
      };
      for (const [size, room] of [['100%', 32], ['200%', 64]] as const) {
        const without = await titles('', size);
        const beside = await titles(`${BACK};`, size);
        cases.forEach(({ name, html, hanging, long }, i) => {
          const said = `${name}, ${size}`;
          const { height, rows, inside, links } = beside[i]!;
          const cut = html.includes('ellipsis');
          // At 200% the room is a fifth of the row: a title of two words may take one more line.
          if (!long && size === '100%') expect(Math.abs(height - without[i]!.height), said).toBeLessThanOrEqual(0.5);
          if (long && !cut) expect(rows.length, said).toBeGreaterThan(1);
          // The icon of a title comes before its text.
          expect(rows[0], said).toBeGreaterThanOrEqual(room - 1);
          for (const start of rows.slice(1)) {
            if (hanging) expect(Math.abs(start), said).toBeLessThanOrEqual(1);
            else expect(start, said).toBeGreaterThanOrEqual(room - 1);
          }
          // The text of a line cut by an ellipsis is longer than what is seen of it.
          if (!cut) expect(inside, said).toBe(true);
          expect(links, said).not.toContain(false);
        });
      }
    });
  }

  test('375px: the arrow counts in the width that sends the actions under the title @engines', async ({ page }) => {
    // A title 16px narrower than the room beside "Edit": it fits alone, not with the 32px of an arrow.
    const place = async (args: string) => {
      await open(page, 375, 800, `${args}title:Record+name;subtitle:Site`);
      // Beside, the actions are at their natural width.
      const free = await header(page).evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector('h1')!);
        return el.clientWidth - 32 - 12 - el.children[1]!.getBoundingClientRect().width - range.getBoundingClientRect().width;
      });
      await header(page).locator('h1').evaluate((el, space) => (el.style.wordSpacing = `${space}px`), free - 16);
      await twoFrames(page);
      const s = await look(page);
      return s.actions!.top < s.title.bottom - 4 ? 'beside' : 'under';
    };
    expect(await place('')).toBe('beside');
    expect(await place(`${BACK};`)).toBe('under');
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
        pressable(s);
        near((s.arrow!.top + s.arrow!.bottom) / 2, (s.title.top + s.title.bottom) / 2);
        expect(s.arrow!.top).toBeGreaterThanOrEqual(0);
      }
    });
  }

  test('375px, scrolled, a title on one line without actions: natural, and the whole area is in view @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};actions:none;title:Record`);
    await scrollTo(page, END);
    await expect(header(page)).not.toHaveAttribute('data-object-page-condensed');
    const s = await look(page);
    pressable(s);
    expect(s.area!.top).toBeGreaterThanOrEqual(0);
  });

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
    pressable(await look(page));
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

  // `nothing`: a component that renders null; `silent`: a status that only assistive technology reads; `hollow`: an empty
  // `span`; `hidden` and `gone`: a button with `hidden`, and with `display: none`.
  for (const [width, height, status] of [[375, 667, true], [375, 667, false], [412, 830, true], [412, 830, false]] as const) {
    for (const nothing of [['nothing', 'silent'], ['hollow', 'hidden', 'gone']]) {
      test(`${width}x${height}, ${status ? 'a' : 'no'} status, ${nothing.join(', ')}: actions with nothing to see change neither the form of the scrolled header nor its status and title @engines`, async ({ page }) => {
        const seen: Record<string, unknown> = {};
        for (const actions of ['none', ...nothing]) {
          await open(page, width, height, `${BACK};actions:${actions};title:Record;${status ? 'status:!true' : `subtitle:${words(4)}`}`);
          for (const [size, scale] of [['100%', 1], ['125%', 1.25], ['200%', 2]] as const) {
            await page.evaluate((value) => (document.documentElement.style.fontSize = value), size);
            const state = async () => {
              return {
                ...(await look(page)),
                actions: undefined,
                condensed: await header(page).getAttribute('data-object-page-condensed'),
                size: await header(page).locator('h1').evaluate((el) => getComputedStyle(el).fontSize),
                status: await header(page).locator('.rop-op-header-status').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width)),
              };
            };
            await scrollTo(page, 0);
            const top = await state();
            await scrollTo(page, END);
            const end = await state();
            const said = `${actions}, ${size}, status ${status}`;
            // Without a status, and with one that is on the line of the title, there is nothing to gain.
            if (!status || size === '100%') expect([end.condensed, end.size], said).toEqual([null, `${20 * scale}px`]);
            if (actions === 'none') seen[size] = { top, end };
            else if (actions === 'nothing') expect({ top, end }, said).toEqual(seen[size]);
            else {
              const { top: before, end: after } = seen[size] as { top: typeof top; end: typeof end };
              // The room above the title is there with any actions that render something: CSS cannot tell that it has no height.
              // With a title or a subtitle that fills the row they also go under it, a gap of 12px lower.
              const more = (top.header.height - before.header.height) / scale;
              expect(Math.min(Math.abs(more - 4), Math.abs(more - 16)), `${said}: ${more}`).toBeLessThanOrEqual(0.5);
              near(top.title.top, before.title.top + 4 * scale, 0.5);
              expect({ condensed: end.condensed, size: end.size, status: end.status }, said).toEqual({ condensed: after.condensed, size: after.size, status: after.status });
            }
          }
        }
      });
    }
  }

  test('condensed, a component that renders nothing among the actions leaves the title its whole width @engines', async ({ page }) => {
    for (const [width, height] of [[375, 667], [1280, 200]] as const) {
      const seen: unknown[] = [];
      for (const actions of ['none', 'nothing']) {
        await open(page, width, height, `${BACK};actions:${actions};title:${words(40)}`);
        await condense(page);
        seen.push({ ...(await look(page)), actions: undefined });
      }
      expect(seen[1]).toEqual(seen[0]);
    }
  });

  for (const width of [375, 1280]) {
    test(`${width}px: actions that render nothing at first, then come, leave the header as if they had always been there`, async ({ page }) => {
      await open(page, width, 667, `${BACK};actions:two;title:${words(8)}`);
      const measure = async () => {
        await twoFrames(page);
        const { header: box, title, actions } = await look(page);
        const published = await page.locator(SCROLLER).evaluate((el) => el.style.getPropertyValue('--rop-object-page-header-height'));
        return { box, title, actions, published };
      };
      const always = await measure();
      await header(page).evaluate((el) => {
        const actions = el.children[1]!;
        const parts = [...actions.childNodes];
        actions.replaceChildren();
        (window as unknown as { fill: () => void }).fill = () => actions.replaceChildren(...parts);
      });
      expect((await measure()).box.height).toBeLessThanOrEqual(always.box.height);
      await page.evaluate(() => (window as unknown as { fill: () => void }).fill());
      await expect.poll(measure).toEqual(always);
    });
  }

  test('375px: a link right under the arrow, in the subtitle, is the one that is pressed @engines', async ({ page }) => {
    await open(page, 375, 667, `${BACK};actions:edit;title:Record`);
    await header(page).locator('[data-object-page-subtitle]').evaluate((el) => (el.innerHTML = '<a href="#details">Riverside warehouse</a>'));
    await twoFrames(page);
    const s = await look(page);
    near(s.subtitle!.left, 16, 0.5);
    // The area ends with the plate: it reaches 4px into the line under it, not 8.
    near(s.area!.bottom, s.arrow!.bottom, 0.1);
    pressable(s);
    expect(
      await header(page).locator('[data-object-page-subtitle] a').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [r.top + 1, r.bottom - 1].map((y) => document.elementFromPoint(r.left + 4, y) === el);
      }),
    ).toEqual([true, true]);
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
    pressable(await look(page), 88);
  });
});

test.describe('Object Page: "Scroll to top" (#1185)', () => {
  for (const [width, height, edge] of [[375, 667, 16], [1280, 200, 24]] as const) {
    test(`${width}px: 44px tall at least, from the arrow (or the edge) to the end of the title row @engines`, async ({ page }) => {
      for (const back of ['', `${BACK};`]) {
        for (const actions of ['none', 'edit']) {
          await open(page, width, height, `${back}actions:${actions};title:${words(40)}`);
          await condense(page);
          const box = (await toTop(page).boundingBox())!;
          const row = (await header(page).locator('.rop-op-header-row').boundingBox())!;
          const s = await look(page);
          expect(box.height).toBeGreaterThanOrEqual(44 - 0.1);
          near(box.height, row.height + 16, 0.5);
          near(box.x, back ? s.arrow!.right : edge - 4, 0.5);
          near(box.x + box.width, row.x + row.width, 0.5);
          if (actions === 'none') near(box.x + box.width, width - edge, 0.5);
        }
      }
    });
  }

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
