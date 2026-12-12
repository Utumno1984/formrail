import { expect, test, type Page } from '@playwright/test';
import { expectFocusRingInside } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #729: the Field rhythm, measured on `Forms/Field` "Stacked fields with errors" with real bounding boxes:
//   label -> control                                      8px
//   control -> first message (reason, help or error)      4px   (--space-rop-field-message-offset: the focus line
//                                                                is drawn inside the control, #1040)
//   message -> next message of the same field             2px   (--space-rop-field-message-gap)
//   last message -> next label                            24px  (--space-rop-field-gap)
//   control -> next label, no message                     44px  (offset + the reserved caption line + field gap)
// Messages come in this order, in the DOM and on screen: state reason, help, error. Reason and help keep their
// place; the error slot is last and reserves its margin and one line, so a one-line error appearing or going
// away moves nothing, also in a two-column row.
const STORY = 'forms-field--stacked-fields-with-errors';
const WIDTHS = [320, 375, 768, 1024, 1280] as const;
const LABEL_TO_CONTROL = 8;
const MESSAGE_OFFSET = 4;
const MESSAGE_GAP = 2;
const FIELD_GAP = 24;
const CAPTION_LINE = 16;
const STEP = MESSAGE_OFFSET + CAPTION_LINE + FIELD_GAP;
const STEP_PX = 44;

interface Box {
  top: number;
  bottom: number;
}
interface FieldBoxes {
  key: string;
  labelTop: number;
  labelBottom: number;
  controlTop: number;
  controlBottom: number;
  /** The rendered messages, in DOM order, with their kind. */
  messages: (Box & { kind: string; lines: number; clipped: boolean })[];
}

/** Every Field of the story, in the stack order (the two-column row counts once per column). */
const boxes = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="sf-"]'))
      .filter((f) => f.querySelector(':scope > label'))
      .map((f) => {
        const label = f.querySelector(':scope > label')!.getBoundingClientRect();
        const control = f.querySelector('input')!.getBoundingClientRect();
        const messages = Array.from(f.querySelectorAll<HTMLElement>('[id$="-error"], [id$="-reason"], [id$="-help"]')).map((m) => {
          const r = m.getBoundingClientRect();
          const text = m.lastElementChild as HTMLElement; // the text span (after the icon of an error)
          return {
            kind: m.id.split('-').pop()!,
            top: r.top,
            bottom: r.bottom,
            lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)),
            clipped: text.scrollHeight > text.clientHeight + 0.5 || text.scrollWidth > text.clientWidth + 0.5,
          };
        });
        return {
          key: f.dataset.testid!,
          labelTop: label.top,
          labelBottom: label.bottom,
          controlTop: control.top,
          controlBottom: control.bottom,
          messages,
        };
      }),
  ) as Promise<FieldBoxes[]>;

/** Pairs of vertically stacked Fields (the next one below, not the column beside). */
function stacked(fields: FieldBoxes[]): [FieldBoxes, FieldBoxes][] {
  const order = ['sf-fullName', 'sf-email', 'sf-account', 'sf-postalCode', 'sf-phone'];
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return order.slice(0, -1).map((k, i) => [byKey.get(k)!, byKey.get(order[i + 1]!)!]);
}

/** The messages of a field: reason, help, error; the first 4px under the control, then 2px apart. */
function expectMessageOrderAndSpacing(f: FieldBoxes) {
  const kinds = f.messages.map((m) => m.kind);
  expect(kinds, f.key).toEqual(['reason', 'help', 'error'].filter((k) => kinds.includes(k)));
  let prev = f.controlBottom;
  for (const [i, m] of f.messages.entries()) {
    expect(m.top - prev, `${f.key} ${m.kind}`).toBeCloseTo(i === 0 ? MESSAGE_OFFSET : MESSAGE_GAP, 0);
    expect(m.clipped, `${f.key} ${m.kind}`).toBe(false);
    prev = m.bottom;
  }
}

const labelTops = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="sf-"] > label, button[type="submit"]')).map(
      (el) => el.getBoundingClientRect().top,
    ),
  );

for (const width of WIDTHS) {
  test.describe(`#729 field rhythm at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('one-line errors: 8px label, 4px to the first message, 2px between messages, 24px to the next field', async ({
      page,
    }) => {
      await expectPlayToPass(page, STORY);
      const fields = await boxes(page);
      for (const f of fields) {
        expect(f.controlTop - f.labelBottom, f.key).toBeCloseTo(LABEL_TO_CONTROL, 0);
        expectMessageOrderAndSpacing(f);
      }
      for (const [f, next] of stacked(fields)) {
        const last = f.messages[f.messages.length - 1];
        const hasError = f.messages.some((m) => m.kind === 'error');
        for (const m of f.messages) expect(m.lines, `${f.key} ${m.kind}`).toBe(1);
        if (!last) expect(next.labelTop - f.controlBottom, `${f.key} -> ${next.key}`).toBeCloseTo(STEP, 0);
        else if (hasError) expect(next.labelTop - last.bottom, `${f.key} -> ${next.key}`).toBeCloseTo(FIELD_GAP, 0);
        // A reason or a help and no error: the reserved error line (2 + 16px) after the last message.
        else expect(next.labelTop - last.bottom, `${f.key} -> ${next.key}`).toBeCloseTo(MESSAGE_GAP + CAPTION_LINE + FIELD_GAP, 0);
        // A message is always closer to its own control than to the next label.
        if (last) expect(f.messages[0]!.top - f.controlBottom).toBeLessThan(next.labelTop - last.bottom);
      }
      // Some fields of the stack have no error (Full name, corrected by the play), some have one, one has
      // error, reason and help.
      expect(fields.filter((f) => f.messages.some((m) => m.kind === 'error')).length).toBeGreaterThan(0);
      expect(fields.filter((f) => f.messages.length === 0).length).toBeGreaterThan(0);
      expect(fields.some((f) => f.messages.map((m) => m.kind).join() === 'reason,help,error')).toBe(true);
    });

    test('a one-line error appearing or going away moves nothing below it, also in the other column', async ({ page }) => {
      await expectPlayToPass(page, STORY);
      const before = await labelTops(page);
      const city = page.getByTestId('sf-city');
      const cityBox = await city.boundingBox();
      // Going away: correct the postal code (two-column row) and the phone.
      await page.getByRole('textbox', { name: 'Postal code' }).fill('69001');
      await page.getByRole('textbox', { name: 'Phone' }).fill('+33 4 00 00 00 00');
      await expect(page.getByRole('textbox', { name: 'Phone' })).not.toHaveAttribute('aria-invalid');
      await expect(page.getByRole('textbox', { name: 'Postal code' })).not.toHaveAttribute('aria-invalid');
      expect(await labelTops(page)).toEqual(before);
      expect(await city.boundingBox()).toEqual(cityBox);
      // Appearing: empty them and save again.
      await page.getByRole('textbox', { name: 'Postal code' }).fill('');
      await page.getByRole('textbox', { name: 'Phone' }).fill('');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('textbox', { name: 'Phone' })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('textbox', { name: 'Postal code' })).toHaveAttribute('aria-invalid', 'true');
      expect(await labelTops(page)).toEqual(before);
      expect(await city.boundingBox()).toEqual(cityBox);
    });

    test('errors that wrap: the field grows, the messages keep their order and spacing, nothing is cut', async ({ page }) => {
      await expectPlayToPass(page, STORY, 'errorLength:two+lines');
      const fields = await boxes(page);
      for (const f of fields) expectMessageOrderAndSpacing(f);
      for (const [f, next] of stacked(fields)) {
        const error = f.messages.find((m) => m.kind === 'error');
        if (!error) continue;
        expect(error.lines, f.key).toBeGreaterThanOrEqual(2);
        expect(next.labelTop - f.messages[f.messages.length - 1]!.bottom, f.key).toBeCloseTo(FIELD_GAP, 0);
      }
      // The full text is the control's description (not only visible).
      const email = page.getByRole('textbox', { name: 'Email' });
      await expect(email).toHaveAccessibleDescription(
        'The confirmation is sent here. Enter an email address that can receive messages, for example name@example.com.',
      );
    });
  });
}

test('the message appears with no layout animation', async ({ page }) => {
  await expectPlayToPass(page, STORY);
  const motion = await page.locator('[id$="-error"]').first().evaluate((el) => {
    const s = getComputedStyle(el);
    const slot = getComputedStyle(el.parentElement!);
    return { anim: s.animationName, dur: s.transitionDuration, slotAnim: slot.animationName, slotDur: slot.transitionDuration };
  });
  expect(motion).toEqual({ anim: 'none', dur: '0s', slotAnim: 'none', slotDur: '0s' });
});

test('the step stays 44px: 4 + 16 + 24, measured on the shipped tokens, with no style override', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await expectPlayToPass(page, STORY);
  expect(STEP).toBe(STEP_PX);
  const fields = await boxes(page);
  const full = fields.find((f) => f.key === 'sf-fullName')!;
  const email = fields.find((f) => f.key === 'sf-email')!;
  const phone = fields.find((f) => f.key === 'sf-phone')!;
  // Phone has no help: its error is its first message.
  expect(phone.messages.map((m) => m.kind)).toEqual(['error']);
  const err = phone.messages[0]!;
  const save = (await page.getByRole('button', { name: 'Save' }).boundingBox())!;
  expect({
    step: Math.round(email.labelTop - full.controlBottom),
    offset: Math.round(err.top - phone.controlBottom),
    afterMessage: Math.round(save.y - phone.messages[phone.messages.length - 1]!.bottom),
  }).toEqual({ step: STEP_PX, offset: 4, afterMessage: 24 });
});

for (const width of [375, 1280]) {
  test(`a focused field keeps clear of its message at ${width}px (#1040)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await expectPlayToPass(page, STORY);
    // Full name has no message; Email has reason, help and error: the line, 4px above its first message, must not touch it.
    const email = page.getByRole('textbox', { name: 'Email' });
    await email.focus();
    await expectFocusRingInside(email);
  });
}

test('the last Field of its container takes no distance; the others keep it (no manual mb-0)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectPlayToPass(page, 'showcase-record-editing--customer-record-open');
  const margins = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-state]'))
      // Fields that carry the field gap (not the `reserveMessageSpace={false}` ones).
      .filter((f) => f.querySelector(':scope > label') && f.className.includes('--space-rop-field-gap'))
      .map((f) => ({ last: f.parentElement!.lastElementChild === f, mb: parseFloat(getComputedStyle(f).marginBottom) })),
  );
  const last = margins.filter((m) => m.last);
  const others = margins.filter((m) => !m.last);
  expect(last.length).toBeGreaterThan(0);
  expect(others.length).toBeGreaterThan(0);
  for (const m of last) expect(m.mb).toBe(0);
  for (const m of others) expect(m.mb).toBe(FIELD_GAP);
});

// #1040: choice controls (Checkbox, Switch) in a Field with messages keep the same rhythm: the first message 4px under
// the control row, the next Field 24px under the last message or the reserved error line.
for (const story of ['forms-checkbox--field-messages', 'forms-switch--field-messages']) {
  for (const width of [375, 1280]) {
    test(`${story} at ${width}px: 4px to the first message, 24px to the next field`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoStory(page, story);
      const found = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[data-field-error-slot]'))
          .map((slot) => slot.parentElement as HTMLElement)
          .filter((f) => f.className.includes('--space-rop-field-gap'))
          .map((f) => {
            const r = (el: Element) => el.getBoundingClientRect();
            const label = f.querySelector(':scope > label');
            const first = f.querySelector<HTMLElement>('[id$="-reason"], [id$="-help"], [id$="-error"]');
            const before = first ? first.previousElementSibling : null;
            const next = f.nextElementSibling as HTMLElement | null;
            return {
              name: label?.textContent?.trim() ?? '?',
              offset: first && before ? Math.round(r(first).top - r(before).bottom) : null,
              toNext: next && next.querySelector(':scope > label') ? Math.round((r(next).top - r(f).bottom) * 10) / 10 : null,
            };
          }),
      );
      expect(found.length).toBeGreaterThan(1);
      for (const f of found) {
        if (f.offset !== null) expect(f.offset, f.name).toBe(4);
        if (f.toNext !== null) expect(f.toNext, f.name).toBe(24);
      }
      expect(found.some((f) => f.offset !== null)).toBe(true);
      expect(found.some((f) => f.toNext !== null)).toBe(true);
    });
  }
}

// #1040, the 32px Switch row: in a Field, the row of a Checkbox, a Radio and a Switch reserves the room of its focus line
// and the first message is 4px under the row, so the line (inside the row, at its edges) is 4px from the message on all
// three. The visible distance from the control (box, circle, track) to the message is then 4px plus what the row keeps
// under the control: about 8.8px under the 14px box of a Checkbox or a Radio, centred on the first line of its text, and
// about 7.8px under the 24px track of a Switch, in a row with 4px above and below it (measured in Chromium).
const CHOICE_FIELDS = [
  ['Checkbox', 'forms-checkbox--field-messages'],
  ['Radio', 'forms-radiogroup--long-horizontal'],
  ['Switch', 'forms-switch--field-messages'],
] as const;
for (const [control, story] of CHOICE_FIELDS) {
  for (const width of [375, 1280]) {
    for (const dir of ['ltr', 'rtl'] as const) {
      test(`${control} in a Field at ${width}px, ${dir.toUpperCase()}: the line inside the row, the message 4px under it`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await gotoStory(page, story);
        await page.evaluate((d) => {
          document.documentElement.dir = d;
        }, dir);
        const message = page.locator('[id$="-help"], [id$="-error"]').first();
        const input = message.locator('xpath=preceding-sibling::*[1]').locator('input').last();
        // Keyboard focus, so the line is drawn.
        await page.keyboard.press('Shift');
        await input.focus();
        expect(await input.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
        const m = await input.evaluate((el, id) => {
          const row = el.closest('label')!;
          const msg = document.getElementById(id)!;
          const r = row.getBoundingClientRect();
          // The outer bottom edge of the line, on the label or on its `::after` (a box inset from the label's bottom).
          const lines = ([null, '::after'] as const).map((pseudo) => {
            const s = getComputedStyle(row, pseudo);
            if (s.outlineStyle === 'none' || parseFloat(s.outlineWidth) === 0 || (pseudo && s.content === 'none')) return -Infinity;
            const bottom = pseudo ? r.bottom - parseFloat(s.bottom) : r.bottom;
            return bottom + parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
          });
          const round = (n: number) => Math.round(n * 100) / 100;
          const top = msg.getBoundingClientRect().top;
          return {
            rowToMessage: round(top - r.bottom),
            lineToMessage: round(top - Math.max(...lines)),
            controlToMessage: round(top - el.getBoundingClientRect().bottom),
          };
        }, (await message.getAttribute('id'))!);
        expect(m.rowToMessage, 'the message 4px under the row').toBe(4);
        expect(m.lineToMessage, 'the line inside the row, 4px from the message').toBe(4);
        expect(m.controlToMessage, `${control}: the visible distance`).toBeGreaterThanOrEqual(control === 'Switch' ? 7.5 : 8.5);
        expect(m.controlToMessage, `${control}: the visible distance`).toBeLessThanOrEqual(control === 'Switch' ? 8 : 9);
      });
    }
  }
}
