import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass } from './helpers/story';

// #729: the Field rhythm, measured on `Forms/Field` "Stacked fields with errors" with real bounding boxes:
//   label -> control                                      8px
//   control -> first message (error, else reason / help)  8px   (--space-rop-field-message-offset, kept for the
//                                                                outer focus ring, #147)
//   message -> next message of the same field             2px   (--space-rop-field-message-gap)
//   last message -> next label                            24px  (--space-rop-field-gap)
//   control -> next label, no message                     48px  (offset + the reserved caption line + field gap)
// Messages come in this order, in the DOM and on screen: error, state reason, help. With a reason or a help and
// no error, the reserved error line (2 + 16px) stays under the last message, so a one-line error appearing or
// going away moves nothing below the Field, also in a two-column row.
const STORY = 'forms-field--stacked-fields-with-errors';
const WIDTHS = [320, 375, 768, 1024, 1280] as const;
const LABEL_TO_CONTROL = 8;
const MESSAGE_OFFSET = 8;
const MESSAGE_GAP = 2;
const FIELD_GAP = 24;
const CAPTION_LINE = 16;
const STEP = MESSAGE_OFFSET + CAPTION_LINE + FIELD_GAP;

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

/** The messages of a field: error first, 8px under the control, then 2px apart. */
function expectMessageOrderAndSpacing(f: FieldBoxes) {
  const kinds = f.messages.map((m) => m.kind);
  expect(kinds, f.key).toEqual(['error', 'reason', 'help'].filter((k) => kinds.includes(k)));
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

    test('one-line errors: 8px label, error first 8px under the control, 2px between messages, 24px to the next field', async ({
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
        // A reason or a help and no error: the reserved error line stays under the last message.
        else expect(next.labelTop - last.bottom, `${f.key} -> ${next.key}`).toBeCloseTo(MESSAGE_GAP + CAPTION_LINE + FIELD_GAP, 0);
        // A message is always closer to its own control than to the next label.
        if (last) expect(f.messages[0]!.top - f.controlBottom).toBeLessThan(next.labelTop - last.bottom);
      }
      // Some fields of the stack have no error (Full name, corrected by the play), some have one, one has
      // error, reason and help.
      expect(fields.filter((f) => f.messages.some((m) => m.kind === 'error')).length).toBeGreaterThan(0);
      expect(fields.filter((f) => f.messages.length === 0).length).toBeGreaterThan(0);
      expect(fields.some((f) => f.messages.map((m) => m.kind).join() === 'error,reason,help')).toBe(true);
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

    test('errors that wrap: the field grows, the error stays first and closer to its control, nothing is cut', async ({ page }) => {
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
        'Enter an email address that can receive messages, for example name@example.com. The confirmation is sent here.',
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

test('the three rhythm tokens drive the layout: an offset of 0.25rem (inside focus ring) gives a 44px step', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await expectPlayToPass(page, STORY);
  const step = async () => {
    const fields = await boxes(page);
    const full = fields.find((f) => f.key === 'sf-fullName')!;
    const email = fields.find((f) => f.key === 'sf-email')!;
    const err = email.messages.find((m) => m.kind === 'error')!;
    return { step: email.labelTop - full.controlBottom, offset: err.top - email.controlBottom };
  };
  expect(await step()).toEqual({ step: expect.closeTo(STEP, 0), offset: expect.closeTo(MESSAGE_OFFSET, 0) });
  // The change planned with the inside focus ring: one value.
  await page.addStyleTag({ content: ':root { --space-rop-field-message-offset: 0.25rem; }' });
  expect(await step()).toEqual({ step: expect.closeTo(44, 0), offset: expect.closeTo(4, 0) });
});
