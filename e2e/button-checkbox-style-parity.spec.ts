import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// The computed styles of Button and Checkbox (#1112, part 6b). Their state and variant utilities moved to component
// classes, a few bytes per element instead of some 1.8 KB per button and 2.4 KB per checkbox; the look must not change
// by a pixel, and a consumer class must still win where it won. Every value of `button-checkbox-style-parity.json` was
// recorded on `main` (434668ba) BEFORE that change, with these same steps (`PARITY_RECORD=<file>` writes them again):
// every variant x size x state of Button (at rest, disabled, unavailable with a reason, pending, open), the `asChild`
// links, every checked state x mode of Checkbox (bare and labelled), and consumer classes of both, each read at rest,
// under the pointer, pressed and with the keyboard focus, with and without forced colours.

const STORY = 'internal-button-and-checkbox-parity--matrix';
const VALUES = new URL('./button-checkbox-style-parity.json', import.meta.url);

const PROPS = [
  'display', 'maxWidth', 'flexShrink', 'cursor', 'userSelect', 'alignItems', 'justifyContent', 'columnGap', 'textAlign',
  'borderTopLeftRadius', 'borderBottomRightRadius', 'borderTopWidth', 'borderRightWidth', 'borderTopStyle', 'borderLeftStyle',
  'borderTopColor', 'borderBottomColor', 'textDecorationLine', 'fontFamily', 'fontWeight', 'fontSize', 'lineHeight',
  'overflowWrap', 'whiteSpace', 'backgroundColor', 'color', 'webkitTextFillColor', 'paddingTop', 'paddingRight',
  'paddingBottom', 'paddingLeft', 'marginTop', 'marginLeft', 'width', 'height', 'outlineStyle', 'outlineWidth',
  'outlineColor', 'outlineOffset', 'transitionProperty', 'transitionDuration', 'transitionTimingFunction', 'appearance',
  'boxShadow', 'pointerEvents', 'position', 'verticalAlign', 'forcedColorAdjust', 'opacity',
] as const;

type Reading = Record<string, string>;

/** Every element of the fixture and its parts, as `<id>/<part>` -> one line of computed values. */
async function read(page: Page): Promise<Reading> {
  return page.evaluate((props) => {
    const line = (el: Element | null) => {
      if (!el) return '-';
      const s = getComputedStyle(el) as unknown as Record<string, string>;
      return props.map((p) => s[p] ?? '').join('|');
    };
    const out: Record<string, string> = {};
    for (const el of document.querySelectorAll('[data-p]')) {
      const id = el.getAttribute('data-p')!;
      out[id] = line(el);
      if (el instanceof HTMLInputElement) {
        const slot = el.parentElement;
        out[`${id}/row`] = line(el.closest('label'));
        out[`${id}/cell`] = line(el.closest('label')?.firstElementChild ?? null);
        out[`${id}/check`] = line(slot?.querySelectorAll('svg')[0] ?? null);
        out[`${id}/dash`] = line(slot?.querySelectorAll('svg')[1] ?? null);
        out[`${id}/text`] = line(el.closest('label')?.querySelector(':scope > span[id]') ?? null);
      } else {
        out[`${id}/icon`] = line(el.querySelector('svg'));
      }
    }
    return out;
  }, PROPS as unknown as string[]);
}

const ids = (page: Page) => page.locator('[data-p]').evaluateAll((els) => els.map((el) => el.getAttribute('data-p')!));

/** The parts of one element in a reading (the element and its `/part` entries). */
const partsOf = (reading: Reading, id: string) => Object.fromEntries(Object.entries(reading).filter(([k]) => k === id || k.startsWith(`${id}/`)));

/**
 * Waits until no CSS transition is running (at most 3 s), so a reading never lands midway through the motion-safe
 * colour transition of a state change: a value read midway depends on the machine's timing, not on the styles.
 * Only transitions: the spinner of a pending Button is an endless animation and never finishes.
 */
const settle = (page: Page) =>
  page.evaluate(async () => {
    const deadline = performance.now() + 3000;
    for (;;) {
      const running = document.getAnimations().filter((a) => a instanceof CSSTransition && a.playState !== 'finished');
      if (running.length === 0) return;
      if (performance.now() > deadline) throw new Error(`${running.length} transitions still running after 3 s`);
      const left = deadline - performance.now();
      await Promise.race([
        Promise.all(running.map((a) => a.finished.catch(() => undefined))),
        new Promise((resolve) => setTimeout(resolve, left)),
      ]);
    }
  });

async function readStates(page: Page): Promise<Record<string, Reading>> {
  await gotoStory(page, STORY);
  const all = await ids(page);
  await settle(page);
  const out: Record<string, Reading> = { rest: await read(page), hover: {}, active: {}, focus: {} };
  for (const id of all) {
    const el = page.locator(`[data-p="${id}"]`);
    const box = (await el.boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(centre.x, centre.y);
    await settle(page);
    Object.assign(out.hover!, partsOf(await read(page), id));
    await page.mouse.down();
    await settle(page);
    Object.assign(out.active!, partsOf(await read(page), id));
    // Released away from the element: no click, so nothing toggles or navigates.
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await page.keyboard.press('Shift');
    await el.focus();
    await settle(page);
    const focused = await el.evaluate((node) => node.matches(':focus-visible'));
    Object.assign(out.focus!, focused ? partsOf(await read(page), id) : { [id]: 'not focusable' });
    await el.evaluate((node) => (node as HTMLElement).blur());
  }
  return out;
}

for (const forced of [false, true]) {
  test(`Button and Checkbox keep the computed styles of every variant and state${forced ? ', forced colours' : ''}`, async ({ page }) => {
    test.setTimeout(480_000);
    if (forced) await page.emulateMedia({ forcedColors: 'active' });
    const states = await readStates(page);
    const key = forced ? 'forced' : 'normal';
    if (process.env.PARITY_RECORD) {
      let recorded: Record<string, unknown> = {};
      try {
        recorded = JSON.parse(readFileSync(process.env.PARITY_RECORD, 'utf8')) as Record<string, unknown>;
      } catch {
        recorded = { props: PROPS };
      }
      recorded[key] = states;
      writeFileSync(process.env.PARITY_RECORD, `${JSON.stringify(recorded, null, 1)}\n`);
      return;
    }
    const expected = JSON.parse(readFileSync(VALUES, 'utf8')) as { props: string[] } & Record<string, Record<string, Reading>>;
    expect(expected.props).toEqual(PROPS);
    for (const state of ['rest', 'hover', 'active', 'focus']) {
      const want = expected[key]![state]!;
      const got = states[state]!;
      expect(Object.keys(got).sort(), state).toEqual(Object.keys(want).sort());
      // One assertion per element and part, so a failure names it and shows the values that moved.
      for (const [id, value] of Object.entries(want)) expect.soft(got[id], `${state} ${id}`).toBe(value);
    }
  });
}

test('the consumer classes of the fixture win where they won before', async ({ page }) => {
  // The overrides of the matrix, read on their own: each consumer value is the one asked for, not the default's.
  await gotoStory(page, STORY);
  const style = (id: string, prop: string) =>
    page.locator(`[data-p="${id}"]`).evaluate((el, p) => (getComputedStyle(el) as unknown as Record<string, string>)[p]!, prop);
  expect(await style('o-secondary-md-px-2', 'paddingLeft')).toBe('8px');
  expect(await style('o-secondary-md-px-2', 'paddingTop')).toBe('7px');
  expect(await style('o-secondary-md-py-1', 'paddingTop')).toBe('4px');
  expect(await style('o-secondary-md-p-0', 'paddingLeft')).toBe('0px');
  expect(await style('o-secondary-md-h-10', 'height')).toBe('40px');
  expect(await style('o-secondary-icon-sm-size-6', 'width')).toBe('24px');
  expect(await style('o-secondary-md-border-rop-error', 'borderTopColor')).toBe(await style('o-primary-md-bg-rop-error', 'backgroundColor'));
  expect(await style('o-secondary-md-font-[500]', 'fontWeight')).toBe('500');
  expect(await style('o-danger-md-cursor-default', 'cursor')).toBe('default');
  expect(await style('c-false-rest-bare-h-4_w-4', 'width')).toBe('16px');
  expect(await style('c-false-rest-bare-cursor-default', 'cursor')).toBe('default');
  // Not overridden: the defaults.
  expect(await style('b-secondary-md-rest', 'paddingLeft')).toBe('14px');
  expect(await style('b-secondary-md-rest', 'height')).toBe('36px');
  expect(await style('c-false-rest-bare', 'width')).toBe('14px');
  expect(await style('b-danger-md-rest', 'cursor')).toBe('pointer');
});

// The layer order of a consumer stylesheet in mode (a) (packages/core/README.md, "Styles"). A consumer class that
// overrides a plain utility of the component replaces the default in cn(), so it wins wherever the stylesheet is. A
// consumer class with a state chain the component also sets (`aria-disabled:cursor-wait`) used to replace that default
// in cn() too; it is now a declaration of a component class, so it wins through the cascade only: un-layered or in a
// layer after the library's, and not in a layer before it (`styles.css` imported last), as for any other layered CSS.
const CONSUMER_RULES = String.raw`
  .aria-disabled\:cursor-wait[aria-disabled='true'] { cursor: wait; }
  .px-\[3px\] { padding-inline: 3px; }
  .cursor-pointer.layer-probe { cursor: wait; }`;
const PLACEMENTS = [
  { name: 'un-layered', css: CONSUMER_RULES, first: false, state: 'wait', probe: 'wait' },
  { name: 'in a layer after the library', css: `@layer consumer {${CONSUMER_RULES}}`, first: false, state: 'wait', probe: 'wait' },
  { name: 'in a layer before the library', css: `@layer consumer {${CONSUMER_RULES}}`, first: true, state: 'not-allowed', probe: 'pointer' },
] as const;

for (const placement of PLACEMENTS) {
  test(`a consumer stylesheet ${placement.name}: the plain override wins, the same state chain ${placement.state === 'wait' ? 'wins' : 'loses'}`, async ({ page }) => {
    await gotoStory(page, STORY);
    await page.evaluate(({ css, first }) => {
      const style = document.createElement('style');
      style.textContent = css;
      if (first) document.head.prepend(style);
      else document.head.append(style);
    }, placement);
    const style = (id: string, prop: string) =>
      page.locator(`[data-layer="${id}"]`).evaluate((el, p) => (getComputedStyle(el) as unknown as Record<string, string>)[p]!, prop);
    // The probe proves the placement: the same declaration, more specific, loses to the library's layer only before it.
    expect(await style('probe', 'cursor')).toBe(placement.probe);
    expect(await style('plain', 'paddingLeft')).toBe('3px');
    expect(await style('plain', 'paddingRight')).toBe('3px');
    expect(await style('state', 'cursor')).toBe(placement.state);
  });
}
