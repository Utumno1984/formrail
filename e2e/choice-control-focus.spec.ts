import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { keyboardFocus, LINE, ringOf, setArgs, systemColour } from './helpers/field-focus';
import { expectFocusRingInside, FOCUS_RING_CLEARANCE } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The keyboard focus of Checkbox, Radio (#1035) and Switch (#1091), design principle 6: one line around box and inline
// label, inside the label (around a Switch, 2px outside its track); without a label, 2px outside the box. The 3:1 pixel check is in
// e2e/visual/choice-control-focus-contrast.spec.ts.

const CONTROLS = [
  ['Checkbox', 'forms-checkbox--focus-state', 'checkbox'],
  ['Radio', 'forms-radiogroup--focus-state', 'radio'],
  ['Switch', 'forms-switch--focus-state', 'switch'],
] as const;
type Role = (typeof CONTROLS)[number][2];
const OUTSET = { ...LINE, offset: '2px' };
/** Containers that take their width from their content (`overflow: hidden`: what sticks out would be cut). */
const CONTENT_SIZED = ['width: fit-content', 'display: flex; width: max-content', 'display: inline-flex', 'display: table-cell', 'position: absolute', 'float: left', 'display: inline-grid'].map(
  (css) => [css, `${css}; overflow: hidden; padding: 0`] as const,
);
const LONG = 'A long inline label that needs two or more lines in a narrow window';

const root = (page: Page) => page.locator('#storybook-root');
const rowOf = (control: Locator) => control.locator('xpath=ancestor::label');
/** The line the label draws: on its border, or, for a Switch, on its `::after`. */
const pseudoOf = (role: Role) => (role === 'switch' ? '::after' : undefined);
const labelRing = (control: Locator, role: Role) => ringOf(rowOf(control), pseudoOf(role));
const expectRingClear = (control: Locator, role: Role) => expectFocusRingInside(control, { owner: rowOf(control), allowOutset: role === 'switch' ? 2 : undefined });
/** The control in the given state: the box itself, or the first (selected by the play) or the second radio. */
async function controlIn(page: Page, role: Role, checked: boolean): Promise<Locator> {
  const control = root(page).getByRole(role).nth(role === 'radio' && !checked ? 1 : 0);
  if (role !== 'radio') await control.setChecked(checked);
  await expect(control).toBeChecked({ checked });
  await control.blur();
  return control;
}
/** The line around the label, none on the box, in the focus colour. */
async function expectLabelLine(page: Page, control: Locator, role: Role, what: string): Promise<void> {
  expect(await labelRing(control, role), what).toEqual(role === 'switch' ? OUTSET : LINE);
  expect(await colourOf(rowOf(control), 'outlineColor', { pseudo: pseudoOf(role) }), what).toEqual(await colourOf(page, '--color-rop-focus'));
  expect((await ringOf(control)).style, what).toBe('none');
}
async function expectNoLine(control: Locator, role: Role, what?: string): Promise<void> {
  expect([(await labelRing(control, role)).style, (await ringOf(control)).style], what).toEqual(['none', 'none']);
}
/** The box of the label, what lies `below` it (the next radio or field), and what the line must not move. */
const geometry = (control: Locator) =>
  control.evaluate((input) => {
    const box = ({ x, y, width, height }: DOMRect) => ({ x, y, width, height });
    const row = input.closest('label')!;
    const text = row.lastElementChild!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const all = (selector: string) => [...document.querySelectorAll(`#storybook-root :is(${selector})`)].map((el) => box(el.getBoundingClientRect()));
    const edge = row.getBoundingClientRect();
    const below = Math.min(...all('label:has(input), input:not(label *)').map((b) => b.y - edge.bottom).filter((gap) => gap > -1));
    const still = { inputs: all('input'), text: box(text.getBoundingClientRect()), lines: [...range.getClientRects()].map(box), scroll: document.documentElement.scrollWidth };
    return { row: box(edge), below, still };
  });
/** A container in the given style, with a copy of the (first) control and its label as its only child. */
async function cloneInto(page: Page, style: string): Promise<Locator> {
  await root(page).evaluate((el, css) => {
    el.querySelector('#host')?.remove();
    const host = Object.assign(document.createElement('div'), { id: 'host' });
    host.style.cssText = css;
    host.append(el.querySelector('label:has(input)')!.cloneNode(true));
    // A copy: it must not answer for the original (ids), nor join its radio group (name).
    for (const node of host.querySelectorAll('*')) for (const a of ['id', 'for', 'name', 'aria-labelledby']) node.removeAttribute(a);
    el.append(host);
  }, style);
  return root(page).locator('#host');
}

for (const [name, story, role] of CONTROLS) {
  test.describe(name, () => {
    test('labelled: one line around box and label', async ({ page }) => {
      for (const checked of [true, false]) {
        await expectPlayToPass(page, story);
        const control = await controlIn(page, role, checked);
        await expectNoLine(control, role, 'at rest');
        await keyboardFocus(page, control);
        await expectLabelLine(page, control, role, `checked ${checked}`);
        await expectRingClear(control, role);
      }
      // A link or a text field in the text draws its own line, not the one of the control.
      const control = root(page).getByRole(role).first();
      await rowOf(control).evaluate((row) => row.lastElementChild!.insertAdjacentHTML('beforeend', '<a href="#x">terms</a><input aria-label="Other" />'));
      for (const inner of [page.getByRole('link', { name: 'terms' }), page.getByRole('textbox', { name: 'Other' })]) {
        await keyboardFocus(page, inner);
        await expectNoLine(control, role, 'focus inside the text of the label');
      }
    });

    test('labelled: invalid keeps the focus colour, RTL mirrors', async ({ page }) => {
      await expectPlayToPass(page, story, 'invalid:!true');
      const control = root(page).getByRole(role).first();
      await keyboardFocus(page, control);
      await expectLabelLine(page, control, role, 'invalid');
      const text = async () => {
        const { row, still: { lines } } = await geometry(control);
        return { start: lines[0]!.x - row.x, end: row.x + row.width - lines[0]!.x - lines[0]!.width };
      };
      const ltr = await text();
      await page.evaluate(() => (document.documentElement.dir = 'rtl'));
      const rtl = await text();
      expect(rtl.end).toBeCloseTo(ltr.start, 0);
      expect(rtl.start).toBeCloseTo(ltr.end, 0);
      await expectRingClear(control, role);
    });

    test('labelled: nothing moves', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await expectPlayToPass(page, story);
      for (const label of ['Short', LONG]) {
        await setArgs(page, { label });
        await expect(root(page).getByText(label, { exact: true })).toBeVisible();
        const control = root(page).getByRole(role).first();
        await control.blur();
        const before = await geometry(control);
        await keyboardFocus(page, control);
        expect(await geometry(control), label).toEqual(before);
      }
    });

    // The label has 4px of room for the line at the end of its text: a container that takes its width from the label is
    // 4px wider, and the text must not pay for it (a negative margin that takes the room back made every label wrap).
    test('a container as wide as its content', async ({ page }) => {
      await expectPlayToPass(page, story);
      for (const label of ['Yes', 'Include archived records']) {
        await setArgs(page, { label });
        await expect(root(page).getByText(label, { exact: true })).toBeVisible();
        for (const [what, style] of CONTENT_SIZED) {
          const at = `"${label}", ${what}`;
          const host = await cloneInto(page, style);
          const measure = () =>
            host.evaluate((el) => {
              const row = el.querySelector('label')!;
              const range = document.createRange();
              range.selectNodeContents(row.lastElementChild!);
              const end = Math.max(...[...range.getClientRects()].map((r) => r.right));
              const { right, width, height } = row.getBoundingClientRect();
              return { lines: range.getClientRects().length, width, height, room: right - end, overflow: el.scrollWidth - el.clientWidth, outside: right - el.getBoundingClientRect().right };
            });
          const rest = await measure();
          expect(rest.lines, `${at}: one line of text`).toBe(1);
          expect(rest.room, `${at}: the room of the line`).toBeCloseTo(4, 0);
          expect(rest.overflow, `${at}: no overflow`).toBe(0);
          expect(rest.outside, `${at}: the line is not cut`).toBeLessThanOrEqual(0.01);
          await keyboardFocus(page, host.getByRole(role));
          expect(await measure(), `${at}: focused`).toEqual(rest);
        }
      }
    });

    test('unlabelled: 2px outside the box', async ({ page }) => {
      await expectPlayToPass(page, story);
      await setArgs(page, { label: '' });
      await expect(root(page).getByRole(role).last().locator('xpath=ancestor::label')).toHaveText('');
      for (const checked of [true, false]) {
        const control = await controlIn(page, role, checked);
        await keyboardFocus(page, control);
        expect(await ringOf(control)).toEqual(OUTSET);
        expect((await labelRing(control, role)).style).toBe('none');
        await expectFocusRingInside(control, { allowOutset: 2 });
      }
    });

    test('wrapped label at 320 px', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await expectPlayToPass(page, story);
      await setArgs(page, { label: LONG });
      await expect(root(page).getByText(LONG)).toBeVisible();
      const control = root(page).getByRole(role).first();
      await expectRingClear(control, role);
      const { row, below, still: { lines, scroll } } = await geometry(control);
      expect(new Set(lines.map((l) => Math.round(l.y))).size).toBeGreaterThanOrEqual(2);
      for (const l of lines) {
        expect(Math.min(l.x - row.x, row.x + row.width - l.x - l.width)).toBeGreaterThanOrEqual(2 + FOCUS_RING_CLEARANCE);
        expect(l.y >= row.y && l.y + l.height <= row.y + row.height, 'the line encloses every line of text').toBe(true);
      }
      expect(below).toBeGreaterThanOrEqual(FOCUS_RING_CLEARANCE + (role === 'switch' ? 4 : 0));
      expect(scroll).toBeLessThanOrEqual(320);
    });

    for (const dir of ['ltr', 'rtl']) {
      test(`full-width label stays inside a scrolling column, ${dir.toUpperCase()}`, async ({ page }) => {
        await expectPlayToPass(page, story);
        await setArgs(page, { label: LONG.repeat(3) });
        await expect(root(page).getByText(LONG.repeat(3))).toBeVisible();
        await page.evaluate((d) => {
          document.documentElement.dir = d;
          const host = document.querySelector<HTMLElement>('#storybook-root')!;
          Object.assign(host.style, { width: '288px', padding: '0', margin: '0', overflow: 'auto', boxSizing: 'content-box' });
        }, dir);
        const control = root(page).getByRole(role).first();
        // As the column sizes it, then as a flex item that does not shrink: only its own width cap holds it there.
        for (const style of ['', 'align-self: flex-start', 'flex: none; width: max-content']) {
          const { scroll, client, host, row } = await control.evaluate((input, css) => {
            const el = document.querySelector<HTMLElement>('#storybook-root')!;
            const label = input.closest('label')!;
            label.style.cssText = css;
            return { scroll: el.scrollWidth, client: el.clientWidth, host: el.getBoundingClientRect().toJSON(), row: label.getBoundingClientRect().toJSON() };
          }, style);
          expect(client).toBe(288);
          expect(scroll, `no horizontal scroll (${style})`).toBe(client);
          expect(row.width, `the label fills the column (${style})`).toBeCloseTo(288, 0);
          expect(row.right, `the line ends inside the column (${style})`).toBeLessThanOrEqual(host.right + 0.01);
          expect(row.left, `the line starts inside the column (${style})`).toBeGreaterThanOrEqual(host.left - 0.01);
        }
      });
    }

    test('without :has(): the box keeps its line', async ({ page }) => {
      await expectPlayToPass(page, story);
      const control = root(page).getByRole(role).first();
      // What a browser without `:has()` does: it drops every rule whose selector uses it.
      const removed = await page.evaluate(() => {
        let n = 0;
        const strip = (owner: CSSStyleSheet | CSSGroupingRule): void => {
          for (let i = owner.cssRules.length - 1; i >= 0; i--) {
            const rule = owner.cssRules[i]!;
            if (rule instanceof CSSStyleRule && rule.selectorText.includes(':has(')) {
              owner.deleteRule(i);
              n++;
            } else if ('cssRules' in rule) strip(rule as CSSGroupingRule);
          }
        };
        for (const sheet of document.styleSheets) strip(sheet);
        return n;
      });
      expect(removed).toBeGreaterThan(0);
      await keyboardFocus(page, control);
      expect(await ringOf(control)).toEqual(OUTSET);
      expect((await labelRing(control, role)).style).toBe('none');
    });

    test('pointer focus: no line; Space toggles', async ({ page }) => {
      await expectPlayToPass(page, story);
      const control = root(page).getByRole(role).nth(role === 'radio' ? 1 : 0);
      for (const target of [control, rowOf(control).locator('> :last-child')]) {
        await control.blur();
        await page.mouse.click(2, 2);
        await target.click();
        await expect(control).toBeFocused();
        await expectNoLine(control, role);
      }
      // On the radios: from the second, selected by the click, to the first.
      const toggled = root(page).getByRole(role).first();
      const before = await toggled.isChecked();
      await toggled.focus();
      await page.keyboard.press('Space');
      await expect(toggled).toBeChecked({ checked: !before });
    });

    test('forced and locked', async ({ page }) => {
      for (const state of ['forced', 'locked']) {
        await gotoStory(page, story.replace('focus-state', 'manual'), `fieldState:${state}`);
        const control = root(page).getByRole(role).first();
        const before = await control.isChecked();
        await keyboardFocus(page, control);
        await expectLabelLine(page, control, role, state);
        await expectRingClear(control, role);
        await page.keyboard.press('Space');
        await root(page).getByRole(role).last().click();
        await rowOf(control).locator('> :last-child').click();
        await expect(control).toBeChecked({ checked: before });
      }
    });
  });
}

test('Checkbox: the line of an indeterminate one', async ({ page }) => {
  await gotoStory(page, 'forms-checkbox--state-matrix');
  const control = page.getByRole('checkbox', { name: /^Indeterminate \/ default/ });
  await keyboardFocus(page, control);
  await expectLabelLine(page, control, 'checkbox', 'indeterminate');
});

test.describe('Switch: the line around its track', () => {
  const [, STORY, ROLE] = CONTROLS[2];

  // The row keeps 4px above and below the 24px track (#1040: the line, 2px outside the track and 2px wide, stays inside the
  // row, clear of a message 4px under it); the track starts the row and the text comes 8px after it.
  for (const dir of ['ltr', 'rtl']) {
    test(`track, text and row keep their place, the line is 2px around them, ${dir.toUpperCase()}`, async ({ page }) => {
      await expectPlayToPass(page, STORY);
      await page.evaluate((d) => (document.documentElement.dir = d), dir);
      const control = root(page).getByRole(ROLE);
      const measure = () =>
        control.evaluate((input, rtl) => {
          const row = input.closest('label')!;
          const start = (el: Element) => (rtl ? -el.getBoundingClientRect().right : el.getBoundingClientRect().left);
          const own = getComputedStyle(row);
          const line = getComputedStyle(row, '::after');
          return {
            row: [start(row) - start(row.parentElement!), row.getBoundingClientRect().height, own.padding, own.margin],
            track: [start(input) - start(row), input.getBoundingClientRect().width, Math.round(input.getBoundingClientRect().top - row.getBoundingClientRect().top) + 0],
            text: [start(row.lastElementChild!) - start(row), getComputedStyle(row.lastElementChild!).padding],
            line: [line.top, rtl ? line.left : line.right, line.bottom, rtl ? line.right : line.left, parseFloat(line.borderRadius) > 0],
          };
        }, dir === 'rtl');
      const padding = dir === 'rtl' ? '2px 0px 2px 4px' : '2px 4px 2px 0px';
      const place = { row: [0, 32, '4px 0px', '0px'], track: [0, 40, 4], text: [48, padding] };
      await control.blur();
      expect(await measure()).toMatchObject(place);
      await keyboardFocus(page, control);
      expect(await measure()).toEqual({ ...place, line: ['4px', '4px', '4px', '0px', true] });
    });
  }

  test('no scroll is added: a Switch as the last child of a scrolling container', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    for (const label of ['Yes', LONG.repeat(3)]) {
      await setArgs(page, { label });
      await expect(root(page).getByText(label, { exact: true })).toBeVisible();
      for (const dir of ['ltr', 'rtl']) {
        for (const display of ['block', 'grid', 'flex; flex-direction: column', 'flex']) {
          const host = await cloneInto(page, `width: 288px; padding: 0; overflow: auto; direction: ${dir}; display: ${display}`);
          const scroll = () => host.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]);
          const at = `"${label.slice(0, 5)}", ${dir}, ${display}`;
          expect(await scroll(), at).toEqual([0, 0]);
          await keyboardFocus(page, host.getByRole(ROLE));
          expect((await labelRing(host.getByRole(ROLE), ROLE)).style, at).toBe('solid');
          expect(await scroll(), `${at}, focused`).toEqual([0, 0]);
        }
      }
    }
  });

  test('a link, a button and a field in the label stay clickable while the Switch has the focus', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    const control = root(page).getByRole(ROLE);
    const checked = await control.isChecked();
    await rowOf(control).evaluate((row) => row.lastElementChild!.insertAdjacentHTML('beforeend', '<a href="#terms">terms</a><button type="button">More</button><input aria-label="Other" />'));
    for (const inner of [page.getByRole('link', { name: 'terms' }), page.getByRole('button', { name: 'More' }), page.getByRole('textbox', { name: 'Other' })]) {
      await keyboardFocus(page, control);
      const hit = await inner.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2) === el;
      });
      expect(hit, 'nothing lies over it').toBe(true);
      await inner.click();
    }
    expect(new URL(page.url()).hash).toBe('#terms');
    await expect(control).toBeChecked({ checked });
  });
});

// @engines: Chromium's forced-colors emulation forces every outline to Highlight on its own, so Firefox and WebKit are
// the engines that prove the rules are there (see e2e/focus-ring.spec.ts).
test('forced colours @engines', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  for (const [name, story, role] of CONTROLS) {
    await gotoStory(page, story);
    const highlight = await systemColour(page, 'Highlight');
    expect(highlight).not.toBe(await systemColour(page, 'CanvasText'));
    const control = root(page).getByRole(role).first();
    for (const [owner, pseudo] of [[rowOf(control), pseudoOf(role)], [control, undefined]] as const) {
      if (owner === control) await setArgs(page, { label: '' });
      await keyboardFocus(page, control);
      await expect.poll(async () => (await ringOf(owner, pseudo)).style, name).toBe('solid');
      expect(await owner.evaluate((el, part) => getComputedStyle(el, part).outlineColor, pseudo), name).toBe(highlight);
    }
  }
});
