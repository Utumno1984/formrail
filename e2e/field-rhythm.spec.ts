import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass } from './helpers/story';

// #729: the Field owns the distance to the next field (`--space-rop-field-gap`), with its reserved
// error line inside it. Measured on `Forms/Field` "Stacked fields with errors" with real bounding boxes:
//   label -> control                          8px
//   control (or its help / reason) -> error    8px   (the FieldMessage offset, kept for the focus ring, #147)
//   control (or its help / reason) -> next label  36px with no error or a one-line error
//   error -> next label                       12px, also under an error that wraps (the field grows)
// so a message is always closer to its own control than to the next label, and a one-line error
// appearing or going away moves nothing below it, also in a two-column row.
const STORY = 'forms-field--stacked-fields-with-errors';
const WIDTHS = [320, 375, 768, 1024, 1280] as const;
const LABEL_TO_CONTROL = 8;
const MESSAGE_OFFSET = 8;
const FIELD_GAP = 36;
const UNDER_MESSAGE = FIELD_GAP - MESSAGE_OFFSET - 16;

interface FieldBoxes {
  key: string;
  labelTop: number;
  labelBottom: number;
  controlTop: number;
  /** Bottom of the control, or of its last help / reason. */
  describedBottom: number;
  error: { top: number; bottom: number; lines: number; clipped: boolean } | null;
}

/** Every Field of the story, in the stack order (the two-column row counts once per column). */
const boxes = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="sf-"]'))
      .filter((f) => f.querySelector(':scope > label'))
      .map((f) => {
        const label = f.querySelector(':scope > label')!.getBoundingClientRect();
        const control = f.querySelector('input')!.getBoundingClientRect();
        const descs = Array.from(f.querySelectorAll<HTMLElement>(':scope > [id$="-reason"], :scope > [id$="-help"]'));
        const describedBottom = Math.max(control.bottom, ...descs.map((d) => d.getBoundingClientRect().bottom));
        const err = f.querySelector<HTMLElement>('[id$="-error"]');
        const text = (err?.lastElementChild ?? null) as HTMLElement | null; // the text span, after the icon
        const r = err?.getBoundingClientRect();
        return {
          key: f.dataset.testid!,
          labelTop: label.top,
          labelBottom: label.bottom,
          controlTop: control.top,
          describedBottom,
          error:
            err && r && text
              ? {
                  top: r.top,
                  bottom: r.bottom,
                  lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)),
                  clipped: text.scrollHeight > text.clientHeight + 0.5 || text.scrollWidth > text.clientWidth + 0.5,
                }
              : null,
        };
      }),
  ) as Promise<FieldBoxes[]>;

/** Pairs of vertically stacked Fields (the next one below, not the column beside). */
function stacked(fields: FieldBoxes[]): [FieldBoxes, FieldBoxes][] {
  const order = ['sf-fullName', 'sf-email', 'sf-account', 'sf-postalCode', 'sf-phone'];
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return order.slice(0, -1).map((k, i) => [byKey.get(k)!, byKey.get(order[i + 1]!)!]);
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

    test('one-line errors: 8px label, 8px message, 36px between fields, 12px under the message', async ({ page }) => {
      await expectPlayToPass(page, STORY);
      const fields = await boxes(page);
      for (const f of fields) expect(f.controlTop - f.labelBottom, f.key).toBeCloseTo(LABEL_TO_CONTROL, 0);
      for (const [f, next] of stacked(fields)) {
        // The same distance with and without help / reason, with and without a one-line error.
        expect(next.labelTop - f.describedBottom, `${f.key} -> ${next.key}`).toBeGreaterThanOrEqual(FIELD_GAP - 1);
        expect(next.labelTop - f.describedBottom, `${f.key} -> ${next.key}`).toBeLessThanOrEqual(FIELD_GAP + 1);
        if (f.error) {
          expect(f.error.lines, f.key).toBe(1);
          expect(f.error.top - f.describedBottom, f.key).toBeCloseTo(MESSAGE_OFFSET, 0);
          expect(next.labelTop - f.error.bottom, f.key).toBeCloseTo(UNDER_MESSAGE, 0);
          expect(f.error.top - f.describedBottom).toBeLessThan(next.labelTop - f.error.bottom);
        }
      }
      // Some fields of the stack have no error (Full name, corrected by the play), some have one.
      expect(fields.filter((f) => f.error).length).toBeGreaterThan(0);
      expect(fields.filter((f) => !f.error).length).toBeGreaterThan(0);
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

    test('errors that wrap: the field grows, the message stays closer to its control, nothing is cut', async ({ page }) => {
      await expectPlayToPass(page, STORY, 'errorLength:two+lines');
      const fields = await boxes(page);
      for (const [f, next] of stacked(fields)) {
        if (!f.error) continue;
        expect(f.error.lines, f.key).toBeGreaterThanOrEqual(2);
        expect(f.error.clipped, f.key).toBe(false);
        expect(f.error.top - f.describedBottom, f.key).toBeCloseTo(MESSAGE_OFFSET, 0);
        expect(next.labelTop - f.error.bottom, f.key).toBeCloseTo(UNDER_MESSAGE, 0);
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

test('at 375x667 the library rhythm fits at least as many fields per screen as the previous 24px slot + 16px page gap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await expectPlayToPass(page, STORY, 'errors:!true');
  const visible = () =>
    page.evaluate(
      () =>
        Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="sf-"] input')).filter(
          (el) => el.getBoundingClientRect().bottom <= window.innerHeight,
        ).length,
    );
  const now = await visible();
  // The previous rhythm: the reserved line (24px) plus a 16px gap set by the page = a 40px field gap.
  await page.addStyleTag({ content: ':root { --space-rop-field-gap: 2.5rem; }' });
  const before = await visible();
  console.log(`fields fully visible at 375x667: ${now} now, ${before} with the previous rhythm`);
  expect(now).toBeGreaterThanOrEqual(before);
});
