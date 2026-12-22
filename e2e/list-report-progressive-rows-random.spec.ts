import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';
import { FIXTURE, fixtureArgs, fixtureRecords, hold, installFrameHold, mountQueued, release, scroller, table } from './helpers/progressive-rows';

// Random step sequences on a table whose rows mount over a few frames (`progressiveRows`, #1112 part 5b), checked after
// every step against a model written from the contract of the property, not from its code:
// - the real rows are the first rows of the model's order (search, then sort), with no stale row and unique keys; while
//   rows are pending, each frame the test releases adds one block, in order: 30 rows at the first frame of a body, then
//   each block twice the one before;
// - the spacer is there, as tall as the pending rows (±1 px), exactly when rows are pending, and so is the attribute of
//   the scroll container; the body is max(results, 10) × row pitch tall (±1 px);
// - a key (Tab, Shift+Tab, Ctrl+F), a scroll event (any: the page counts them), a print or a change of the rows leave
//   no row pending; a pointer on a mounted row does not mount the others;
// - the focus is where the model puts it (the next or previous control of the page for Tab and Shift+Tab, the control
//   clicked), never on `body`;
// - every real row's checkbox and the selection count match the model's selection; the live region holds the text of
//   the last change of the number of results (nothing at the mount, nothing when rows arrive);
// - after an unmount, no listener and no frame callback of the mount remain.
// Fixed seeds; a failure names the seed and the steps that led to it. `PROGRESSIVE_ROWS_SEED=<seed>` replays one.

const SEQUENCES = 50;
const STEPS = 25;
const TESTS = 10; // the sequences are spread over several tests, so the shards of the e2e job run them in parallel
const FIRST = 30;
const CHUNK = 30; // the block of a body's first frame
const GROWTH = 2; // each next block: twice the one before
const PITCH = 47; // the default `--rop-list-report-row-height` (2.75rem) + 3 px
const MIN_ROWS = 10; // the fixture's `loadingRowCount`
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 375, height: 667 },
];
const QUERIES = ['', 'REC-00', 'REC-01', 'REC-0', 'REC-003', 'REC-02', 'REC-03', 'zzz'];
const WATCHED = ['keydown', 'scroll', 'beforeprint', 'visibilitychange'] as const;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Sort = { column: 'code' | 'amount'; direction: 'asc' | 'desc' } | null;

interface Model {
  n: number;
  query: string;
  sort: Sort;
  mounted: boolean;
  /** Real rows of the body (`Infinity` = all of them). */
  shown: number;
  /** The rows the next frame adds while rows are pending. */
  block: number;
  selected: Set<string>;
  focus: string;
  announced: string;
}

const records = fixtureRecords(336);

/** The results, in order: the codes that contain the query (case-insensitive), sorted as the model says. */
function orderOf(m: Model): string[] {
  const q = m.query.trim().toLowerCase();
  const rows = records.slice(0, m.n).filter((r) => q === '' || r.code.toLowerCase().includes(q));
  if (m.sort) {
    const { column, direction } = m.sort;
    const sign = direction === 'asc' ? 1 : -1;
    rows.sort((a, b) => sign * (column === 'code' ? a.code.localeCompare(b.code) : a.amount - b.amount));
  }
  return rows.map((r) => r.code);
}

/** The next sort of a click on a header: its first direction, the opposite, then none. */
function nextSort(current: Sort, column: 'code' | 'amount'): Sort {
  const first = column === 'code' ? 'desc' : 'asc';
  if (current?.column === column && current.direction !== first) return null;
  if (current?.column === column) return { column, direction: first === 'asc' ? 'desc' : 'asc' };
  return { column, direction: first };
}

const announcement = (count: number) => (count === 0 ? 'No results for the current filters' : count === 1 ? '1 result' : `${count} results`);

/** The page's tab order, as the model sees it (every row is mounted once a key is down). */
function tabOrder(m: Model): string[] {
  const order = ['Before', 'Search', 'Toggle'];
  if (m.mounted) {
    order.push('scroller', 'Select all results', 'Code', 'Customer', 'Amount');
    for (const code of orderOf(m)) order.push(`Select ${code}`, code);
  }
  order.push('After');
  return order;
}

interface Watch {
  __scrolls: number;
  /** The last events that mount the pending rows, with the real rows at their dispatch (for a failure message). */
  __events: string[];
  __listeners: Record<string, number>;
}

/** Counts the scroll events and the listeners of `window` and `document` for the types the mount uses. */
async function installWatch(page: Page): Promise<void> {
  await page.addInitScript((types: readonly string[]) => {
    const w = window as unknown as Window & Watch;
    w.__scrolls = 0;
    w.__listeners = Object.fromEntries(types.map((t) => [t, 0]));
    window.addEventListener('scroll', () => (w.__scrolls += 1), { capture: true, passive: true });
    w.__events = [];
    const rowsNow = () => document.querySelectorAll('table[aria-label="Records"] > tbody > tr:not([data-rop-pending])').length;
    for (const type of ['keydown', 'scroll', 'beforeprint', 'visibilitychange', 'input', 'click']) {
      window.addEventListener(
        type,
        (event) => {
          const target = event.target instanceof Element ? event.target.tagName.toLowerCase() : 'document';
          w.__events.push(`${type}${'key' in event ? `:${(event as KeyboardEvent).key}` : ''} on ${target}, ${rowsNow()} rows`);
          if (w.__events.length > 30) w.__events.shift();
        },
        { capture: true, passive: true },
      );
    }
    const active = new Set<string>();
    const ids = new WeakMap<object, number>();
    let next = 0;
    const idOf = (o: object) => {
      if (!ids.has(o)) ids.set(o, (next += 1));
      return ids.get(o)!;
    };
    const keyOf = (target: EventTarget, type: string, listener: unknown, options: unknown) => {
      const capture = typeof options === 'boolean' ? options : !!(options as AddEventListenerOptions | undefined)?.capture;
      return `${target === window ? 'w' : 'd'}:${type}:${idOf(listener as object)}:${capture}`;
    };
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (this: EventTarget, type, listener, options) {
      if ((this === window || this === document) && types.includes(type) && listener) {
        const key = keyOf(this, type, listener, options);
        if (!active.has(key)) {
          active.add(key);
          w.__listeners[type] = (w.__listeners[type] ?? 0) + 1;
        }
      }
      return add.call(this, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (this: EventTarget, type, listener, options) {
      if ((this === window || this === document) && types.includes(type) && listener) {
        const key = keyOf(this, type, listener, options);
        if (active.delete(key)) w.__listeners[type] = (w.__listeners[type] ?? 0) - 1;
      }
      return remove.call(this, type, listener, options);
    };
  }, WATCHED);
}

const scrolls = (page: Page) => page.evaluate(() => (window as unknown as Watch).__scrolls);
const listeners = (page: Page) => page.evaluate(() => ({ ...(window as unknown as Watch).__listeners }));

interface Observed {
  attribute: boolean;
  spacers: number;
  spacerHeight: number;
  spacerInView: number;
  codes: string[];
  checked: boolean[];
  bodyHeight: number;
  lastRealRowTop: number;
  viewBottom: number;
  focus: string;
  selectedText: string;
  live: string;
}

/** Everything the model checks, read in one go. */
function observe(page: Page): Promise<Observed> {
  return page.evaluate(() => {
    const t = document.querySelector<HTMLTableElement>('table[aria-label="Records"]');
    const container = t?.parentElement ?? null;
    const active = document.activeElement as HTMLElement | null;
    let focus = 'none';
    if (!active || active === document.body) focus = 'body';
    else if (active === container) focus = 'scroller';
    else if (active.textContent === 'Mount' || active.textContent === 'Unmount') focus = 'Toggle';
    else focus = active.getAttribute('aria-label') ?? active.textContent ?? '?';
    const selectedText = document.querySelector('[data-testid="selected"]')?.textContent ?? '';
    const live = document.querySelector('main [aria-live="polite"]')?.textContent ?? '';
    if (!t || !container) {
      return { attribute: false, spacers: 0, spacerHeight: 0, spacerInView: 0, codes: [], checked: [], bodyHeight: 0, lastRealRowTop: 0, viewBottom: 0, focus, selectedText, live };
    }
    const body = t.tBodies[0]!;
    const rows = [...body.rows];
    const spacers = rows.filter((r) => r.hasAttribute('data-rop-pending'));
    const real = rows.filter((r) => !r.hasAttribute('data-rop-pending') && r.querySelector('button'));
    const box = container.getBoundingClientRect();
    const top = Math.max(0, box.top + container.clientTop);
    const bottom = Math.min(window.innerHeight, box.top + container.clientTop + container.clientHeight);
    const spacerRect = spacers[0]?.getBoundingClientRect();
    return {
      attribute: container.hasAttribute('data-rop-rows-pending'),
      spacers: spacers.length,
      spacerHeight: spacerRect?.height ?? 0,
      spacerInView: spacerRect ? Math.max(0, Math.min(bottom, spacerRect.bottom) - Math.max(top, spacerRect.top)) : 0,
      codes: real.map((r) => r.querySelector('button')!.textContent ?? ''),
      checked: real.map((r) => (r.querySelector('input[type="checkbox"]') as HTMLInputElement).checked),
      bodyHeight: body.getBoundingClientRect().height,
      lastRealRowTop: real.at(-1)?.getBoundingClientRect().top ?? 0,
      viewBottom: bottom,
      focus,
      selectedText,
      live,
    };
  });
}

async function runSequence(page: Page, seed: number): Promise<void> {
  const random = mulberry32(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const n = pick([31, 61, 200, 336]);
  let viewport = pick(VIEWPORTS);
  const scrollerKind = pick(['box', 'page'] as const);
  const touch = (test.info().project.use as { hasTouch?: boolean }).hasTouch === true;
  const log: string[] = [`seed ${seed}: ${n} rows, ${viewport.width} × ${viewport.height}, ${scrollerKind} scroller${touch ? ', touch' : ''}`];
  let events: string[] = [];
  const fail = (message: string): never => {
    throw new Error(`${message}\n${log.join('\n')}\nlast events: ${events.join(' | ')}\nreplay: PROGRESSIVE_ROWS_SEED=${seed}`);
  };

  await page.setViewportSize(viewport);
  await gotoStory(page, FIXTURE, fixtureArgs({ rows: n, scroller: scrollerKind }));
  await page.evaluate(() => sessionStorage.clear());
  await hold(page);
  const baseline = await listeners(page);

  const m: Model = { n, query: '', sort: null, mounted: false, shown: 0, block: CHUNK, selected: new Set(), focus: 'body', announced: '' };
  const results = () => orderOf(m);

  // The scroll events counted from here are the step's (a step that must leave the earlier ones out moves the mark).
  let scrollMark = 0;
  const nativeFrame = () =>
    page.evaluate(() => new Promise<void>((resolve) => (window as unknown as { __frames: { native: (cb: () => void) => void } }).__frames.native(() => resolve())));
  const position = () => page.evaluate(() => {
    const c = document.querySelector('table[aria-label="Records"]')?.parentElement;
    return `${window.scrollY}:${c?.scrollTop ?? 0}`;
  });

  /** A body that appears: the first rows (and the ones the view needs), or every row up to the threshold. */
  const freshBody = async () => {
    events = await page.evaluate(() => (window as unknown as Watch).__events);
    const count = results().length;
    if (count === 0) return;
    // A new body starts its blocks again.
    m.block = CHUNK;
    if (count <= FIRST) {
      m.shown = Infinity;
      return;
    }
    // A scroll the browser makes when the body comes back (scroll anchoring of a scroller left scrolled) mounts every
    // row, like any scroll: it is dispatched by the next frame.
    await nativeFrame();
    if ((await scrolls(page)) !== scrollMark) {
      m.shown = Infinity;
      return;
    }
    // The layout effect adds the rows in view: read how many it added, then check it added no more than needed.
    const o = await observe(page);
    if (o.codes.length < FIRST) fail(`a new body holds ${o.codes.length} rows, fewer than ${FIRST}`);
    if (o.codes.length > FIRST && o.lastRealRowTop >= o.viewBottom) fail(`the rows added before the paint go past the view (${o.codes.length})`);
    m.shown = o.codes.length >= count ? Infinity : o.codes.length;
  };

  /** A change of the rows: every row at once while a body stays; a new body when it comes back from no results. */
  const rowsChanged = async (before: string[]) => {
    const after = results();
    const same = before.length === after.length && before.every((code, i) => code === after[i]);
    if (!m.mounted) return;
    if (after.length === 0) {
      m.shown = 0;
    } else if (before.length === 0) {
      await freshBody();
    } else if (!same) {
      m.shown = Infinity;
    }
    if (after.length !== before.length) m.announced = announcement(after.length);
  };

  const check = async () => {
    events = await page.evaluate(() => (window as unknown as Watch).__events);
    const o = await observe(page);
    const order = results();
    if (o.focus === 'body') fail('the focus is on body');
    if (o.focus !== m.focus) fail(`focus: expected ${m.focus}, got ${o.focus}`);
    if (o.selectedText !== `${order.filter((c) => m.selected.has(c)).length} selected`) fail(`selection count: ${o.selectedText}`);
    if (!m.mounted || order.length === 0) {
      if (o.codes.length !== 0) fail(`no row expected, got ${o.codes.length}`);
      if (o.attribute || o.spacers !== 0) fail('no row is pending without a body');
      if ((await mountQueued(page)) !== 0) fail('a frame callback of the mount without a body');
      if (m.mounted && o.live !== m.announced) fail(`live region: expected "${m.announced}", got "${o.live}"`);
      return;
    }
    const shown = Math.min(m.shown, order.length);
    const pending = shown < order.length;
    const expected = order.slice(0, shown);
    if (o.codes.length !== expected.length || o.codes.some((c, i) => c !== expected[i])) {
      fail(`rows: expected ${expected.length} (${expected.slice(-3).join(', ')}), got ${o.codes.length} (${o.codes.slice(-3).join(', ')})`);
    }
    if (new Set(o.codes).size !== o.codes.length) fail('a row is in the body twice');
    if (o.attribute !== pending) fail(`data-rop-rows-pending: expected ${pending}`);
    if (o.spacers !== (pending ? 1 : 0)) fail(`spacers: expected ${pending ? 1 : 0}, got ${o.spacers}`);
    // One sequence of frames while rows are pending (the detector of the unmount check proves itself here), none after.
    const frames = await mountQueued(page);
    if (frames !== (pending ? 1 : 0)) fail(`frame callbacks of the mount: expected ${pending ? 1 : 0}, got ${frames}`);
    if (pending && Math.abs(o.spacerHeight - (order.length - shown) * PITCH) > 1) fail(`spacer height ${o.spacerHeight} for ${order.length - shown} rows`);
    if (Math.abs(o.bodyHeight - Math.max(order.length, MIN_ROWS) * PITCH) > 1) fail(`body height ${o.bodyHeight} for ${order.length} rows`);
    o.checked.forEach((checked, i) => {
      if (checked !== m.selected.has(o.codes[i]!)) fail(`checkbox of ${o.codes[i]}: expected ${!checked}`);
    });
    if (o.live !== m.announced) fail(`live region: expected "${m.announced}", got "${o.live}"`);
  };

  // The first mount.
  await page.getByRole('button', { name: 'Mount', exact: true }).click();
  m.mounted = true;
  m.focus = 'Toggle';
  await freshBody();
  await check();

  const keyDown = () => {
    if (m.mounted && results().length > 0) m.shown = Infinity;
  };

  for (let step = 0; step < STEPS; step += 1) {
    const order = results();
    const hasBody = m.mounted && order.length > 0;
    const pendingNow = hasBody && m.shown < order.length;
    const tabs = tabOrder(m);
    const at = tabs.indexOf(m.focus);
    type Step = { name: string; weight: number; ok: boolean; run: () => Promise<void> };
    const steps: Step[] = [
      {
        name: 'release frames',
        weight: pendingNow ? 6 : 1,
        ok: true,
        run: async () => {
          const k = 1 + Math.floor(random() * 3);
          log.push(`  release ${k}`);
          await release(page, k);
          for (let frame = 0; frame < k && hasBody && m.shown !== Infinity; frame += 1) {
            const next = m.shown + m.block;
            m.block *= GROWTH;
            m.shown = next >= order.length ? Infinity : next;
          }
        },
      },
      {
        name: 'Tab',
        weight: 2,
        ok: at >= 0 && at < tabs.length - 1 && order.length > 0,
        run: async () => {
          await page.keyboard.press('Tab');
          keyDown();
          m.focus = tabOrder(m)[at + 1]!;
        },
      },
      {
        name: 'Shift+Tab',
        weight: 2,
        ok: at > 0 && order.length > 0,
        run: async () => {
          await page.keyboard.press('Shift+Tab');
          keyDown();
          m.focus = tabOrder(m)[at - 1]!;
        },
      },
      {
        name: 'Ctrl+F',
        weight: 1,
        ok: true,
        run: async () => {
          await page.keyboard.press('Control+f');
          keyDown();
        },
      },
      {
        name: 'scroll',
        weight: 2,
        ok: m.mounted,
        run: async () => {
          const how = pick(['wheel', 'scrollTop'] as const);
          log.push(`  scroll by ${how}`);
          if (how === 'wheel') {
            const box = (await scroller(page).boundingBox())!;
            const from = await position();
            await page.mouse.move(Math.min(box.x + 40, viewport.width - 10), Math.min(Math.max(box.y + 60, 10), viewport.height - 10));
            await page.mouse.wheel(0, random() < 0.7 ? 400 : -400);
            // The wheel scrolls in a later frame: wait for the move (none at an end of the range).
            for (let i = 0; i < 10 && (await position()) === from; i += 1) await nativeFrame();
          } else if (scrollerKind === 'box') {
            const target = Math.floor(random() * 3000);
            await scroller(page).evaluate((el, top) => (el.scrollTop = top), target);
          } else {
            const target = Math.floor(random() * 3000);
            await page.evaluate((top) => window.scrollTo(0, top), target);
          }
        },
      },
      {
        name: 'select all',
        weight: 1,
        ok: hasBody,
        run: async () => {
          await page.getByRole('checkbox', { name: 'Select all results' }).click();
          const all = order.every((c) => m.selected.has(c));
          for (const c of order) {
            if (all) m.selected.delete(c);
            else m.selected.add(c);
          }
          m.focus = 'Select all results';
        },
      },
      {
        name: 'select a row',
        weight: 2,
        ok: hasBody,
        run: async () => {
          // A mounted row whose checkbox is in view, below the sticky head: a pointer there scrolls nothing.
          const targets = await page.evaluate(() => {
            const t = document.querySelector<HTMLTableElement>('table[aria-label="Records"]')!;
            const c = t.parentElement!;
            const box = c.getBoundingClientRect();
            const top = Math.max(0, box.top + c.clientTop) + t.tHead!.getBoundingClientRect().height + 4;
            const bottom = Math.min(window.innerHeight, box.top + c.clientTop + c.clientHeight) - 4;
            const left = Math.max(0, box.left);
            const right = Math.min(window.innerWidth, box.left + c.clientWidth);
            return [...t.tBodies[0]!.rows]
              .filter((r) => !r.hasAttribute('data-rop-pending') && r.querySelector('button'))
              .map((r) => {
                const b = r.querySelector('input[type="checkbox"]')!.getBoundingClientRect();
                return { code: r.querySelector('button')!.textContent ?? '', x: b.left + b.width / 2, y: b.top + b.height / 2, b };
              })
              .filter(({ b }) => b.top >= top && b.bottom <= bottom && b.left >= left && b.right <= right);
          });
          if (targets.length === 0) {
            log.push('  (no row checkbox in view)');
            return;
          }
          const target = pick(targets);
          log.push(`  ${touch ? 'tap' : 'click'} ${target.code}`);
          if (touch) await page.touchscreen.tap(target.x, target.y);
          else await page.mouse.click(target.x, target.y);
          if (m.selected.has(target.code)) m.selected.delete(target.code);
          else m.selected.add(target.code);
          m.focus = `Select ${target.code}`;
        },
      },
      {
        name: 'sort',
        weight: 2,
        ok: m.mounted,
        run: async () => {
          const column = pick(['code', 'amount'] as const);
          log.push(`  sort ${column}`);
          await table(page)
            .getByRole('button', { name: column === 'code' ? 'Code' : 'Amount', exact: true })
            .click();
          m.sort = nextSort(m.sort, column);
          m.focus = column === 'code' ? 'Code' : 'Amount';
          await rowsChanged(order);
        },
      },
      {
        name: 'search',
        weight: 2,
        ok: true,
        run: async () => {
          const query = pick(QUERIES);
          log.push(`  search "${query}"`);
          // Playwright clears a field with the Delete key (a key: it mounts the pending rows before the rows change);
          // any other text is inserted without a key.
          await page.getByRole('searchbox', { name: 'Search' }).fill(query);
          if (query === '') keyDown();
          m.query = query;
          m.focus = 'Search';
          await rowsChanged(order);
        },
      },
      {
        name: 'beforeprint',
        weight: 1,
        ok: true,
        run: async () => {
          await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
          if (hasBody) m.shown = Infinity;
        },
      },
      {
        name: 'resize',
        weight: 1,
        ok: true,
        run: async () => {
          viewport = viewport === VIEWPORTS[0] ? VIEWPORTS[1]! : VIEWPORTS[0]!;
          log.push(`  resize to ${viewport.width} × ${viewport.height}`);
          await page.setViewportSize(viewport);
        },
      },
      {
        name: 'unmount and mount',
        weight: 1,
        ok: true,
        run: async () => {
          if (m.mounted) {
            await page.getByRole('button', { name: 'Unmount', exact: true }).click();
            m.mounted = false;
            m.shown = 0;
            m.focus = 'Toggle';
            // Nothing of the mount is left: its listeners and its frame callback.
            const now = await listeners(page);
            for (const type of WATCHED) if (now[type] !== baseline[type]) fail(`${type} listeners after the unmount: ${now[type]}, before the mount: ${baseline[type]}`);
            const left = await mountQueued(page);
            if (left !== 0) fail(`${left} frame callbacks of the mount after the unmount`);
            // The page that gets shorter scrolls back: that scroll is dispatched before the new mount.
            await nativeFrame();
            scrollMark = await scrolls(page);
          }
          await page.getByRole('button', { name: 'Mount', exact: true }).click();
          m.mounted = true;
          m.focus = 'Toggle';
          m.announced = '';
          await freshBody();
        },
      },
    ];
    const candidates = steps.filter((s) => s.ok);
    const total = candidates.reduce((sum, s) => sum + s.weight, 0);
    let r = random() * total;
    const chosen = candidates.find((s) => (r -= s.weight) < 0) ?? candidates[candidates.length - 1]!;
    log.push(`${step + 1}. ${chosen.name}${pendingNow ? ' (rows pending)' : ''}`);
    scrollMark = await scrolls(page);
    if (chosen.name !== 'unmount and mount' && pendingNow) {
      // A "during the mount" step runs while rows are pending.
      await expect(scroller(page)).toHaveAttribute('data-rop-rows-pending', '');
    }
    await chosen.run();
    // Any scroll during the step (a wheel, a position, a resize that moves the page, a focus that brings a row into
    // view) mounts every pending row: the browser dispatches it before the next frame's paint.
    await nativeFrame();
    if ((await scrolls(page)) !== scrollMark && m.mounted && results().length > 0) m.shown = Infinity;
    await check();
  }
}

test.describe('progressiveRows random sequences', () => {
  test.beforeEach(async ({ page }) => {
    await installFrameHold(page);
    await installWatch(page);
  });

  const only = Number(process.env.PROGRESSIVE_ROWS_SEED);
  if (Number.isInteger(only) && only > 0) {
    test(`random sequences during the mount match the model (seed ${only})`, async ({ page }) => runSequence(page, only));
    return;
  }
  const perTest = Math.ceil(SEQUENCES / TESTS);
  for (let t = 0; t < TESTS; t++) {
    const seeds = Array.from({ length: perTest }, (_, k) => 1112_500 + t * perTest + k);
    test(`random sequences during the mount match the model (seeds ${seeds[0]}-${seeds[seeds.length - 1]})`, async ({ page }) => {
      test.setTimeout(240_000);
      for (const seed of seeds) await runSequence(page, seed);
    });
  }
  test('random sequences during the mount match the model, by touch (seeds 1112600-1112604) @touch', async ({ page }) => {
    test.setTimeout(240_000);
    for (const seed of [1112_600, 1112_601, 1112_602, 1112_603, 1112_604]) await runSequence(page, seed);
  });
});
