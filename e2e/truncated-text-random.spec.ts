import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass } from './helpers/story';

// Random gesture sequences over three truncated texts (#1112, the tooltip mounted at the first gesture), checked
// after every step against a model of the page written from the component's contract, not from its code:
// - at most one tooltip, only on a text that is truncated now and hovered or focused now, with its current full text;
// - a pointer arriving on a truncated text opens its tooltip, and so does a Tab onto one already in view;
// - Escape leaves no tooltip and the focus where it was;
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
  await page.mouse.move(AWAY.x, AWAY.y);
  await page.getByRole('button', { name: 'Start' }).focus();
  const m: Model = { texts: VARIANTS.map((v) => v[0]!), wide: [false, false, false], focus: 0 };
  const log: string[] = [];

  for (let step = 0; step < STEPS; step++) {
    const kind = pick(['hover', 'hover', 'leave', 'tab', 'tab', 'shiftTab', 'escape', 'blur', 'scroll', 'resize', 'retext'] as const);
    const i = Math.floor(random() * 3);
    let expectOpen: string | null = null;
    let expectNone = false;
    switch (kind) {
      case 'hover': {
        if (!(await inView(page, i))) {
          log.push(`hover ${i} (out of view: leave)`);
          await page.mouse.move(AWAY.x, AWAY.y, { steps: 3 });
          break;
        }
        log.push(`hover ${i}`);
        // Always from away: every hover is a new arrival on the text.
        await page.mouse.move(AWAY.x, AWAY.y, { steps: 3 });
        const b = (await page.getByTestId(`text-${i}`).boundingBox())!;
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 });
        if (truncated(m, i)) expectOpen = m.texts[i]!;
        break;
      }
      case 'leave':
        log.push('leave');
        await page.mouse.move(AWAY.x, AWAY.y, { steps: 3 });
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
        await page.getByTestId('scroller').evaluate((el, t) => (el.scrollTop = t), top);
        break;
      }
      case 'resize':
        m.wide[i] = !m.wide[i];
        log.push(`resize ${i} to ${m.wide[i] ? 'wide' : 'narrow'}`);
        await page.getByTestId(`box-${i}`).evaluate((el, px) => ((el as HTMLElement).style.width = `${px}px`), m.wide[i] ? WIDE : NARROW);
        break;
      case 'retext': {
        const text = pick(VARIANTS[i]!.filter((t) => t !== m.texts[i]));
        m.texts[i] = text;
        log.push(`retext ${i} to "${text}"`);
        await page.evaluate(
          ([index, t]) =>
            (window as unknown as { __truncatedFixture: { setText: (i: number, t: string) => void } }).__truncatedFixture.setText(
              index as number,
              t as string,
            ),
          [i, text],
        );
        break;
      }
    }
    try {
      if (expectOpen !== null) await expect.poll(() => tooltipText(page), { timeout: 3000 }).toEqual([expectOpen]);
      if (expectNone) await expect.poll(() => tooltipText(page), { timeout: 2000 }).toEqual([]);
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
