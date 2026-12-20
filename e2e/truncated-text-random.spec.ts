import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass } from './helpers/story';

// Random gesture sequences over three truncated texts (#1112, the tooltip mounted at the first gesture), checked
// after every step against a model of the page written from the component's contract, not from its code:
// - at most one tooltip, only on a text that is truncated now and hovered or focused now, with its current full text;
// - a pointer arriving on a truncated text opens its tooltip, and so does a Tab onto one already in view;
// - Escape leaves no tooltip and the focus where it was;
// - a click on a text (a press and a release, also one so quick that the page has not rendered in between) leaves no
//   tooltip on it, and moves the focus to it when it is a real click; the next Tab onto a truncated text still opens it;
// - every text keeps its DOM node; the focus is where the keys put it; truncation is what the widths and texts say.
// Fixed seeds; a failure names the seed and the steps that led to it.

const STORY = 'internal-truncatedtextgesturefixture--random';
const SEQUENCES = 50;
const STEPS = 30;
const TESTS = 10; // the sequences are spread over several tests, so the shards of the e2e job run them in parallel

// Per text: two long texts (truncated in a narrow box, fitting in a wide one) and a short one (always fits). All distinct,
// so a tooltip names its text by its content.
const VARIANTS = [
  [
    'Harbourline Traders - order 2026/0042 waiting for the warehouse',
    'Harbourline Traders - order 2026/0043 shipped to the regional hub',
    'Order 42',
  ],
  [
    'Contoso Pharmaceuticals - invoice 2026/0173 approved by finance',
    'Contoso Pharmaceuticals - invoice 2026/0174 sent back for review',
    'Invoice 173',
  ],
  [
    'Fabrikam Logistics - delivery note 2026/0311 signed at the gate',
    'Fabrikam Logistics - delivery note 2026/0312 lost in transit',
    'Note 311',
  ],
];
const NARROW = 160;
const WIDE = 1200;
// The order of the tab stops of the page.
const ORDER = ['Start', 0, 1, 2, 'End'] as const;
type Stop = (typeof ORDER)[number];
// A spot of the page with no text and no tooltip near it.
const AWAY = { x: 1100, y: 640 };

interface Model {
  texts: string[];
  wide: boolean[];
  focus: number; // index in ORDER
  pointer: number | null; // the text the pointer rests on, as far as the steps tell (null: away, or not known)
}

const isLong = (text: string) => text.length > 30;
const truncated = (m: Model, i: number) => isLong(m.texts[i] ?? '') && !m.wide[i];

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

/** The DOM against the model: the list of what does not match (empty when it all does). */
function violations(page: Page, m: Model) {
  return page.evaluate(
    ({ texts, wide, focus, order }) => {
      const found: string[] = [];
      const w = window as unknown as { __nodes: Element[] };
      const els = texts.map((_, i) => document.querySelector<HTMLElement>(`[data-testid="text-${i}"]`)!);
      els.forEach((el, i) => {
        if (el !== w.__nodes[i]) found.push(`text ${i} is not the node it was at mount`);
        if (el.textContent !== texts[i]) found.push(`text ${i} reads "${el.textContent}"`);
        const isTruncated = el.scrollWidth > el.clientWidth;
        const expected = (texts[i] ?? '').length > 30 && !wide[i];
        if (isTruncated !== expected) found.push(`text ${i} truncated: ${isTruncated}, the model says ${expected}`);
      });
      const tips = Array.from(document.querySelectorAll('[role="tooltip"]'));
      if (tips.length > 1) found.push(`${tips.length} tooltips`);
      for (const tip of tips) {
        const owner = texts.indexOf(tip.textContent ?? '');
        if (owner < 0) {
          found.push(`a tooltip reads "${tip.textContent}", the full text of no text`);
          continue;
        }
        const el = els[owner]!;
        if (!(el.scrollWidth > el.clientWidth)) found.push(`the tooltip of text ${owner} is open, but the text fits`);
        const hovered = el.matches(':hover') || (tip.parentElement ?? tip).matches(':hover');
        if (!hovered && document.activeElement !== el) found.push(`the tooltip of text ${owner} is open with no hover and no focus`);
      }
      const stop = order[focus];
      const active = document.activeElement as HTMLElement | null;
      const expectedActive =
        typeof stop === 'number' ? els[stop] : Array.from(document.querySelectorAll('button')).find((b) => b.textContent === stop);
      if (active !== expectedActive) found.push(`the focus is on "${active?.textContent ?? active?.tagName}", the model says ${stop}`);
      return found;
    },
    { texts: m.texts, wide: m.wide, focus: m.focus, order: ORDER as unknown as Stop[] },
  );
}

const tooltipText = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll('[role="tooltip"]')).map((t) => t.textContent));

/**
 * A press and a release on text `i`, a click and the pointer leaving, all dispatched in one task: what a busy main thread
 * hands to the page at once, before it renders (untrusted events: the real pointer does not move, the focus stays).
 */
const quickClick = (page: Page, i: number) =>
  page.evaluate((index) => {
    const el = document.querySelector(`[data-testid="text-${index}"]`)!;
    const init = { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointermove', init));
    el.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', init));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new PointerEvent('pointerout', { ...init, relatedTarget: document.body }));
  }, i);

/** Whether text `i` is entirely inside the visible part of the scroller (a pointer or a Tab reaches it with no scroll). */
const inView = (page: Page, i: number) =>
  page.evaluate((index) => {
    const el = document.querySelector(`[data-testid="text-${index}"]`)!.getBoundingClientRect();
    const box = document.querySelector('[data-testid="scroller"]')!.getBoundingClientRect();
    return el.top >= box.top + 2 && el.bottom <= box.bottom - 2;
  }, i);

async function runSequence(page: Page, seed: number) {
  const random = mulberry32(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  await expectPlayToPass(page, STORY);
  await page.evaluate(() => {
    const w = window as unknown as { __nodes: Element[] };
    w.__nodes = [0, 1, 2].map((i) => document.querySelector(`[data-testid="text-${i}"]`)!);
  });
  let at = { ...AWAY };
  const moveTo = async (x: number, y: number, steps: number) => {
    await page.mouse.move(x, y, { steps });
    at = { x, y };
  };
  await moveTo(AWAY.x, AWAY.y, 1);
  await page.getByRole('button', { name: 'Start' }).focus();
  const m: Model = { texts: VARIANTS.map((v) => v[0]!), wide: [false, false, false], focus: 0, pointer: null };
  /**
   * An arrival on text `i` from just outside its right edge (8 px out, then 12 px in). The way there runs along the
   * column of AWAY, right of every narrow text and its tooltip: a way across another text, or the grace area of an open
   * tooltip, would be a gesture of its own.
   */
  const approach = async (i: number) => {
    await moveTo(AWAY.x, at.y, 2);
    const b = (await page.getByTestId(`text-${i}`).boundingBox())!;
    const scroller = (await page.getByTestId('scroller').boundingBox())!;
    const right = Math.min(b.x + b.width, scroller.x + scroller.width - 4); // a wide text is clipped by the scroller
    const y = b.y + b.height / 2;
    await moveTo(AWAY.x, y, 3);
    await moveTo(right + 8, y, 2);
    await moveTo(right - 12, y, 2);
    m.pointer = i;
  };
  const log: string[] = [];

  for (let step = 0; step < STEPS; step++) {
    const kind = pick([
      'hover',
      'hover',
      'hoverNear',
      'wiggle',
      'click',
      'click',
      'quickClick',
      'leave',
      'tab',
      'tab',
      'shiftTab',
      'escape',
      'blur',
      'scroll',
      'resize',
      'retext',
    ] as const);
    const i = Math.floor(random() * 3);
    let expectOpen: string | null = null;
    let expectNone = false;
    let expectNotOn: string | null = null;
    switch (kind) {
      case 'hover': {
        if (!(await inView(page, i))) {
          log.push(`hover ${i} (out of view: leave)`);
          await moveTo(AWAY.x, AWAY.y, 3);
          m.pointer = null;
          break;
        }
        log.push(`hover ${i}`);
        // From away: a new arrival on the text.
        await moveTo(AWAY.x, AWAY.y, 3);
        const b = (await page.getByTestId(`text-${i}`).boundingBox())!;
        await moveTo(b.x + b.width / 2, b.y + b.height / 2, 3);
        m.pointer = i;
        if (truncated(m, i)) expectOpen = m.texts[i]!;
        break;
      }
      case 'hoverNear': {
        if (!(await inView(page, i))) {
          log.push(`hover ${i} from near (out of view: skipped)`);
          break;
        }
        log.push(`hover ${i} from near`);
        await approach(i);
        if (truncated(m, i)) expectOpen = m.texts[i]!;
        break;
      }
      case 'wiggle': {
        const on = m.pointer;
        if (on === null || !(await inView(page, on))) {
          log.push('wiggle (the pointer is on no text: skipped)');
          break;
        }
        // Moves that stay on the text: no arrival, so nothing the model can tell (a dismissed tooltip stays dismissed).
        log.push(`wiggle on ${on}`);
        const b = (await page.getByTestId(`text-${on}`).boundingBox())!;
        const x = b.x + 10 + random() * Math.min(b.width - 20, 120);
        await moveTo(x, b.y + b.height / 2 - 2, 2);
        await moveTo(x + 3, b.y + b.height / 2 + 1, 2);
        break;
      }
      case 'click': {
        if (!(await inView(page, i))) {
          log.push(`click ${i} (out of view: skipped)`);
          break;
        }
        log.push(`click ${i}${m.pointer === i ? '' : ' (arriving from near)'}`);
        if (m.pointer !== i) await approach(i);
        await page.mouse.down();
        await page.mouse.up();
        // The text is a tab stop: the click focuses it (a pointer focus, which opens nothing), and closes its tooltip.
        m.focus = ORDER.indexOf(i as Stop);
        expectNone = true;
        break;
      }
      case 'quickClick': {
        // With no tooltip shown in the last 300 ms (the provider's instant reopening window, `skipDelayDuration`): a quick
        // click inside it opens the tooltip at once and the close in the same task is lost, on `main` as well (the
        // tooltip's open state is controlled, and Radix compares the close with the state of the last render).
        if ((await tooltipText(page)).length > 0) {
          log.push(`quick click ${i} (a tooltip is open: skipped)`);
          break;
        }
        await page.waitForTimeout(400);
        log.push(`quick click ${i} (press, release, click and leave before a render)`);
        await quickClick(page, i);
        expectNotOn = m.texts[i]!;
        break;
      }
      case 'leave':
        log.push('leave');
        await moveTo(AWAY.x, AWAY.y, 3);
        m.pointer = null;
        break;
      case 'tab':
      case 'shiftTab': {
        const next = m.focus + (kind === 'tab' ? 1 : -1);
        if (next < 0 || next >= ORDER.length) {
          log.push(`${kind} (at the edge: skipped)`);
          break;
        }
        const target = ORDER[next];
        const visible = typeof target === 'number' ? await inView(page, target) : true;
        log.push(`${kind} to ${target}`);
        await page.keyboard.press(kind === 'tab' ? 'Tab' : 'Shift+Tab');
        m.focus = next;
        // A text scrolled into view by the focus closes its tooltip at once (an ancestor scrolled): exact only in view.
        if (typeof target === 'number' && visible && truncated(m, target)) expectOpen = m.texts[target]!;
        break;
      }
      case 'escape':
        log.push('escape');
        await page.keyboard.press('Escape');
        expectNone = true;
        break;
      case 'blur':
        log.push('blur (script focus on Start)');
        await page.getByRole('button', { name: 'Start' }).focus();
        m.focus = 0;
        break;
      case 'scroll': {
        const top = pick([0, 120, 260, 400]);
        log.push(`scroll to ${top}`);
        // The step ends when the `scroll` event of its own scroll is delivered (a frame later), not when `scrollTop` is
        // written: a late event would close the tooltip a following Tab has just opened. No change, no event.
        await page.getByTestId('scroller').evaluate(
          (el, t) =>
            new Promise<void>((resolve) => {
              const before = el.scrollTop;
              el.scrollTop = t;
              if (el.scrollTop === before) return resolve();
              el.addEventListener('scroll', () => resolve(), { once: true });
            }),
          top,
        );
        m.pointer = null;
        break;
      }
      case 'resize':
        m.wide[i] = !m.wide[i];
        m.pointer = null;
        log.push(`resize ${i} to ${m.wide[i] ? 'wide' : 'narrow'}`);
        await page.getByTestId(`box-${i}`).evaluate((el, px) => ((el as HTMLElement).style.width = `${px}px`), m.wide[i] ? WIDE : NARROW);
        break;
      case 'retext': {
        const text = pick(VARIANTS[i]!.filter((t) => t !== m.texts[i]));
        m.texts[i] = text;
        log.push(`retext ${i} to "${text}"`);
        // The step ends when the re-render is on the page (two frames), not when the state is queued.
        await page.evaluate(
          async ([index, t]) => {
            (window as unknown as { __truncatedFixture: { setText: (i: number, t: string) => void } }).__truncatedFixture.setText(
              index as number,
              t as string,
            );
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          },
          [i, text],
        );
        break;
      }
    }
    try {
      if (expectOpen !== null) await expect.poll(() => tooltipText(page), { timeout: 3000 }).toEqual([expectOpen]);
      if (expectNone) await expect.poll(() => tooltipText(page), { timeout: 2000 }).toEqual([]);
      if (expectNotOn !== null) await expect.poll(() => tooltipText(page), { timeout: 2000 }).not.toContain(expectNotOn);
      await expect.poll(() => violations(page, m), { timeout: 2000 }).toEqual([]);
    } catch (error) {
      throw new Error(
        `seed ${seed}, step ${step + 1} (${log[log.length - 1]}): ${(error as Error).message}\nsteps:\n${log.map((s, n) => `${n + 1}. ${s}`).join('\n')}`,
      );
    }
  }
}

test.describe('TruncatedText: random gesture sequences', () => {
  const perTest = SEQUENCES / TESTS;
  for (let t = 0; t < TESTS; t++) {
    const seeds = Array.from({ length: perTest }, (_, n) => 1112_000 + t * perTest + n);
    test(`random gesture sequences match the model (seeds ${seeds[0]}-${seeds[seeds.length - 1]})`, async ({ page }) => {
      test.setTimeout(180_000);
      for (const seed of seeds) await runSequence(page, seed);
    });
  }
});
