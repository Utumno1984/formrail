import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectFocusRingInside, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `forms-switch--${name}`;
const toggle = (page: Page): Locator => page.getByRole('switch');
// The label of an inline-labelled Switch draws its focus line, 2px outside its track (#1091).
const expectLabelFocusLine = (control: Locator) => expectFocusRingInside(control, { owner: control.locator('xpath=ancestor::label'), allowOutset: 2 });
const FIELD_LABEL = (page: Page) => page.locator('label', { hasText: /^Notifications$/ });
const INLINE = 'Email notifications';

/** Signed distance between the centre of the thumb and the centre of the track (negative = left). */
const thumbOffset = (el: Locator) =>
  el.evaluate((input) => {
    const track = input.getBoundingClientRect();
    const thumb = input.nextElementSibling!.getBoundingClientRect();
    return thumb.left + thumb.width / 2 - (track.left + track.width / 2);
  });

test.describe('Forms/Switch: stories play', () => {
  for (const name of ['playground', 'async-hydration', 'async-save', 'uncontrolled-blocked-walkthrough']) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('mouse and keyboard (default)', () => {
  test('click on the track, on the inline label and on the Field label toggle it; Space too', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const el = toggle(page);
    await expect(el).not.toBeChecked();
    await el.click();
    await expect(el).toBeChecked();
    await page.getByText(INLINE).click();
    await expect(el).not.toBeChecked();
    await FIELD_LABEL(page).click();
    await expect(el).toBeChecked();
    await page.mouse.click(2, 2);
    await page.keyboard.press('Tab');
    await expect(el).toBeFocused();
    await page.keyboard.press('Space');
    await expect(el).not.toBeChecked();
  });

  test('Enter does not toggle it', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(toggle(page)).not.toBeChecked();
  });

  test('the row is at least 24px tall, the track is at least 24px wide and the focus ring is visible', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const box = (await toggle(page).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(24);
    expect(box.width).toBeGreaterThanOrEqual(24);
    await page.keyboard.press('Tab');
    await expectLabelFocusLine(toggle(page));
  });
});

test.describe('state without colour', () => {
  test('the thumb centre is left of the track centre when off and right of it when on, in the same place', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const el = toggle(page);
    const off = await thumbOffset(el);
    expect(off).toBeLessThan(0);
    await el.click();
    await expect.poll(() => thumbOffset(el)).toBeGreaterThan(0);
    // The thumb is still sliding for a few frames after the first positive offset: wait for its
    // transition to end, then read once.
    await el.evaluate((input) => Promise.allSettled(input.nextElementSibling!.getAnimations().map((a) => a.finished)).then(() => undefined));
    expect(Math.abs((await thumbOffset(el)) + off)).toBeLessThan(1);
  });

  test('the width of the row does not change between on and off', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const row = page.locator('label', { has: toggle(page) });
    const before = (await row.boundingBox())!.width;
    await toggle(page).click();
    await expect(toggle(page)).toBeChecked();
    expect((await row.boundingBox())!.width).toBe(before);
  });

  test('RTL: the thumb starts on the right and moves to the left', async ({ page }) => {
    await gotoStory(page, STORY('rtl'));
    const [off, on] = [toggle(page).nth(0), toggle(page).nth(1)];
    await expect(on).toBeChecked();
    expect(await thumbOffset(off)).toBeGreaterThan(0);
    expect(await thumbOffset(on)).toBeLessThan(0);
  });

  test('forced-colors: on and off differ by thumb position and by colour', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await gotoStory(page, STORY('state-matrix'));
    const read = async (name: string) =>
      page
        .locator('label', { hasText: new RegExp(`^${name} / default$`) })
        .locator('xpath=..')
        .evaluate((cell) => {
          const input = cell.querySelector('input')!;
          const thumb = input.nextElementSibling!;
          const track = input.getBoundingClientRect();
          const t = thumb.getBoundingClientRect();
          return {
            offset: t.left + t.width / 2 - (track.left + track.width / 2),
            thumb: getComputedStyle(thumb).backgroundColor,
            trackBg: getComputedStyle(input).backgroundColor,
            border: getComputedStyle(input).borderTopColor,
          };
        });
    const off = await read('Off');
    const on = await read('On');
    expect(off.offset).toBeLessThan(0);
    await expect.poll(async () => (await read('On')).offset).toBeGreaterThan(0);
    // The thumb never disappears into the track.
    expect(off.thumb).not.toBe(off.trackBg);
    expect(on.thumb).not.toBe(on.trackBg);
    expect(on.trackBg).not.toBe(off.trackBg);
  });
});

test.describe('motion', () => {
  test('with reduced motion the thumb is immediately in the final position', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoStory(page, STORY('manual'));
    const el = toggle(page);
    const off = await thumbOffset(el);
    await el.click();
    // Read in the same task as the click result: no transition may be running.
    const after = await el.evaluate((input) => {
      const thumb = input.nextElementSibling as HTMLElement;
      const track = input.getBoundingClientRect();
      const t = thumb.getBoundingClientRect();
      return {
        offset: t.left + t.width / 2 - (track.left + track.width / 2),
        duration: getComputedStyle(thumb).transitionDuration,
        running: thumb.getAnimations().length,
      };
    });
    expect(after.offset).toBeCloseTo(-off, 0);
    expect(after.duration).toBe('0s');
    expect(after.running).toBe(0);
  });

  test('without reduced motion the thumb has the feedback transition', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gotoStory(page, STORY('manual'));
    const duration = await toggle(page).evaluate(
      (input) => getComputedStyle(input.nextElementSibling!).transitionDuration,
    );
    expect(duration).toBe('0.12s');
  });
});

const GESTURES: Array<[string, (page: Page) => Promise<void>]> = [
  ['click on the track', async (page) => toggle(page).click()],
  ['click on the inline label', async (page) => page.getByText(INLINE).click()],
  ['click on the Field label', async (page) => FIELD_LABEL(page).click()],
  [
    'Space',
    async (page) => {
      await toggle(page).focus();
      await page.keyboard.press('Space');
    },
  ],
];
const calls = (page: Page) => page.getByTestId('calls');

for (const state of ['forced', 'locked'] as const) {
  test.describe(`${state}`, () => {
    test('Tab reaches it, aria-readonly, described by the reason, focus ring visible', async ({ page }) => {
      await gotoStory(page, STORY('manual'), `fieldState:${state};checked:!true`);
      const el = toggle(page);
      await page.keyboard.press('Tab');
      await expect(el).toBeFocused();
      await expect(el).toHaveAttribute('aria-readonly', 'true');
      await expect(el).toHaveAccessibleDescription(/Decided by the framework agreement/);
      await expectLabelFocusLine(el);
    });

    for (const initial of [true, false]) {
      for (const [name, gesture] of GESTURES) {
        const start = initial ? 'on' : 'off';
        test(`controlled, ${name}, starting ${start}: state unchanged`, async ({ page }) => {
          await gotoStory(page, STORY('manual'), `fieldState:${state};checked:!${initial}`);
          await expect(toggle(page)).toBeChecked({ checked: initial });
          const off = await thumbOffset(toggle(page));
          await gesture(page);
          await expect(toggle(page)).toBeChecked({ checked: initial });
          await gesture(page);
          await expect(toggle(page)).toBeChecked({ checked: initial });
          expect(await thumbOffset(toggle(page))).toBeCloseTo(off, 0);
        });

        test(`uncontrolled, ${name}, starting ${start}: state unchanged and nothing reported`, async ({ page }) => {
          await gotoStory(page, STORY('uncontrolled-blocked'), `fieldState:${state};checked:!${initial}`);
          await expect(toggle(page)).toBeChecked({ checked: initial });
          await gesture(page);
          await expect(toggle(page)).toBeChecked({ checked: initial });
          await gesture(page);
          await expect(toggle(page)).toBeChecked({ checked: initial });
          await expect(calls(page)).toHaveText('[]');
        });
      }
    }

    test('uncontrolled: after blocked gestures and unlocking, a normal click toggles and reports', async ({ page }) => {
      await gotoStory(page, STORY('uncontrolled-blocked'), `fieldState:${state}`);
      for (const [, gesture] of GESTURES) await gesture(page);
      await expect(toggle(page)).not.toBeChecked();
      await page.getByRole('button', { name: 'Unlock' }).click();
      await expect(toggle(page)).not.toHaveAttribute('aria-readonly', 'true');
      await toggle(page).click();
      await expect(toggle(page)).toBeChecked();
      await expect(calls(page)).toHaveText('[true]');
      await toggle(page).click();
      await expect(toggle(page)).not.toBeChecked();
      await expect(calls(page)).toHaveText('[true,false]');
    });
  });
}

test.describe('uncontrolled in a form', () => {
  test('after Reset the next click still reports', async ({ page }) => {
    await gotoStory(page, STORY('uncontrolled-blocked'));
    await page.getByRole('button', { name: 'Unlock' }).click();
    await toggle(page).click();
    await expect(calls(page)).toHaveText('[true]');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(toggle(page)).not.toBeChecked();
    await toggle(page).click();
    await expect(toggle(page)).toBeChecked();
    await expect(calls(page)).toHaveText('[true,true]');
  });
});

test.describe('Field that becomes locked while focused', () => {
  test('the focus stays on the switch and Space no longer changes it', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await expect(toggle(page)).toBeChecked();
    // The button takes the focus, then returns it to the switch: the Field is now forced.
    await page.getByRole('button', { name: 'Force this value' }).click();
    await expect(toggle(page)).toHaveAttribute('aria-readonly', 'true');
    await toggle(page).focus();
    await page.keyboard.press('Space');
    await expect(toggle(page)).toBeFocused();
    await expect(toggle(page)).toBeChecked();
  });
});

test.describe('disabled', () => {
  test('out of the tab order and no click changes it', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'fieldState:disabled');
    const el = toggle(page);
    await expect(el).toBeDisabled();
    await page.keyboard.press('Tab');
    await expect(el).not.toBeFocused();
    // `force`: Playwright otherwise waits for a label of a disabled control to become enabled.
    await page.getByText(INLINE).click({ force: true });
    await FIELD_LABEL(page).click({ force: true });
    await el.click({ force: true });
    await expect(el).not.toBeChecked();
  });
});

test.describe('form', () => {
  test('submits name only when on; Reset goes back to defaultChecked', async ({ page }) => {
    await gotoStory(page, STORY('in-form'));
    const news = page.getByRole('switch', { name: 'Newsletter' });
    const alerts = page.getByRole('switch', { name: 'Alerts' });
    await expect(news).toBeChecked();
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.locator('form')).toHaveAttribute('data-submitted', '["news"]');
    await news.click();
    await alerts.click();
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.locator('form')).toHaveAttribute('data-submitted', '["alerts"]');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(news).toBeChecked();
    await expect(alerts).not.toBeChecked();
  });
});

// #292: controlled in a form. The real Chromium Reset changes only the DOM; the switch must keep
// showing the React state, report nothing for the reset, and the next real click must still report.
test.describe('controlled in a form (#292)', () => {
  test('Reset keeps the switch aligned with the state, reports nothing, and the next click reports', async ({ page }) => {
    await gotoStory(page, STORY('controlled-in-form'));
    const sw = toggle(page);
    // The story's play already ran (on, Reset, off): it ends off with two calls. Drive it again by hand.
    await expect(calls(page)).toHaveText('[true,false]');
    await expect(sw).not.toBeChecked();
    await sw.click();
    await expect(sw).toBeChecked();
    await expect(calls(page)).toHaveText('[true,false,true]');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByTestId('state')).toHaveText('true');
    await expect(sw).toBeChecked();
    await expect(calls(page)).toHaveText('[true,false,true]');
    await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(page.getByTestId('state')).toHaveText('false');
    await expect(calls(page)).toHaveText('[true,false,true,false]');
  });
});

test.describe('layout', () => {
  test('375px: the matrix and the long label do not overflow, the switch stays on top of a wrapped label', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, STORY('field-messages'));
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    const long = page.getByRole('switch', { name: /Digest/ });
    const label = page.locator('label', { has: long });
    const top = (await long.boundingBox())!.y;
    const labelBox = (await label.boundingBox())!;
    expect(labelBox.height).toBeGreaterThan(48);
    expect(top - labelBox.y).toBeLessThan(12);
    await gotoStory(page, STORY('state-matrix'));
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
  });
});

test.describe('accessibility', () => {
  for (const name of ['manual', 'state-matrix', 'field-messages', 'rtl']) {
    test(`${name}: no axe violations`, async ({ page }) => {
      await gotoStory(page, STORY(name));
      await expectNoA11yViolations(page);
    });
  }

  test('forced and invalid states: no axe violations', async ({ page }) => {
    await gotoStory(page, STORY('manual'), 'fieldState:forced;invalid:!true;required:!true');
    await expectNoA11yViolations(page);
  });
});

// #223: the UncontrolledBlocked Controls act on the DOM, and Lock / Unlock switch the Field state
// after mount (dashed <-> solid) without remounting the switch.
test.describe('UncontrolledBlocked: Controls and Lock / Unlock', () => {
  const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock', exact: true });
  const unlockButton = (page: Page) => page.getByRole('button', { name: 'Unlock', exact: true });
  const borderStyle = (page: Page) => toggle(page).evaluate((el) => getComputedStyle(el).borderTopStyle);

  test('without arguments it starts locked; fieldState:default starts it editable', async ({ page }) => {
    await gotoStory(page, STORY('uncontrolled-blocked'));
    await expect(toggle(page)).toHaveAttribute('aria-readonly', 'true');
    await expect(page.getByTestId('field-state')).toHaveText('locked');
    await expect(lockButton(page)).toBeDisabled();
    await gotoStory(page, STORY('uncontrolled-blocked'), 'fieldState:default');
    await expect(toggle(page)).not.toHaveAttribute('aria-readonly');
    await expect(page.getByTestId('field-state')).toHaveText('default');
    await expect(unlockButton(page)).toBeDisabled();
    await toggle(page).click();
    await expect(toggle(page)).toBeChecked();
    await expect(calls(page)).toHaveText('[true]');
  });

  test('invalid and required reach the switch as aria-invalid and aria-required', async ({ page }) => {
    await gotoStory(page, STORY('uncontrolled-blocked'), 'invalid:!true;required:!true');
    await expect(toggle(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(toggle(page)).toHaveAttribute('aria-required', 'true');
    await gotoStory(page, STORY('uncontrolled-blocked'));
    await expect(toggle(page)).not.toHaveAttribute('aria-invalid');
    await expect(toggle(page)).not.toHaveAttribute('aria-required');
  });

  test('fieldLabel is part of the accessible name', async ({ page }) => {
    await gotoStory(page, STORY('uncontrolled-blocked'), 'fieldLabel:Consent');
    await expect(toggle(page)).toHaveAccessibleName(/Consent/);
    await expect(page.locator('label', { hasText: /^Consent$/ })).toBeVisible();
  });

  test('Lock / Unlock alternate the dashed and the solid border; the value stays (no remount)', async ({ page }) => {
    await gotoStory(page, STORY('uncontrolled-blocked'), 'fieldState:default');
    expect(await borderStyle(page)).toBe('solid');
    await toggle(page).click();
    const node = await toggle(page).elementHandle();
    await lockButton(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-readonly', 'true');
    expect(await borderStyle(page)).toBe('dashed');
    await expect(toggle(page)).toBeChecked();
    expect(await node!.evaluate((el) => el.isConnected)).toBe(true);
    await unlockButton(page).click();
    await expect(toggle(page)).not.toHaveAttribute('aria-readonly');
    expect(await borderStyle(page)).toBe('solid');
    await expect(toggle(page)).toBeChecked();
    await expect(calls(page)).toHaveText('[true]');
  });

  test('checked:!true mounts the switch on and reports nothing', async ({ page }) => {
    await gotoStory(page, STORY('uncontrolled-blocked'), 'checked:!true');
    await expect(toggle(page)).toBeChecked();
    await expect(calls(page)).toHaveText('[]');
  });
});

// #1073: the track is 40x24 and the thumb keeps a 4px inset whatever `box-sizing` the host page sets.
const RESETS: Record<string, string | null> = {
  'no reset': null,
  'unlayered border-box reset': '*, ::before, ::after { box-sizing: border-box }',
  'border-box reset in a later layer': '@layer host-reset { *, ::before, ::after { box-sizing: border-box } }',
};

test.describe('track and thumb geometry under a page box-sizing reset', () => {
  for (const [setup, css] of Object.entries(RESETS)) {
    for (const dir of ['ltr', 'rtl'] as const) {
      for (const on of [false, true]) {
        test(`${setup}, ${dir}, ${on ? 'on' : 'off'}: track 40x24, thumb 16x16 with a 4px inset`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: 'reduce' }); // no transition: the thumb is at rest when measured
          await gotoStory(page, STORY('manual'));
          if (css) await page.addStyleTag({ content: css });
          await page.evaluate((d) => (document.documentElement.dir = d), dir);
          const el = toggle(page);
          if ((await el.isChecked()) !== on) await el.setChecked(on);
          // Guard: the setup really reached the elements. A checkbox is `border-box` for the browser itself, so the
          // input cannot tell the setups apart: the box around it (a span, `content-box` by default) does. Without
          // it the geometry below would pass even if the reset silently stopped applying.
          const sizing = await el.evaluate((input) => ({
            input: getComputedStyle(input).boxSizing,
            box: getComputedStyle(input.parentElement!).boxSizing,
          }));
          expect(sizing).toEqual({ input: 'border-box', box: css ? 'border-box' : 'content-box' });
          const r = await el.evaluate((input) => {
            const t = input.getBoundingClientRect();
            const h = input.nextElementSibling!.getBoundingClientRect();
            return { t: [t.left, t.top, t.width, t.height] as number[], h: [h.left, h.top, h.width, h.height] as number[] };
          });
          const [tl, tt, tw, th] = r.t as [number, number, number, number];
          const [hl, ht, hw, hh] = r.h as [number, number, number, number];
          expect([tw, th, hw, hh]).toEqual([40, 24, 16, 16]);
          expect(ht - tt).toBe(4);
          const fromStart = dir === 'ltr' ? hl - tl : tl + tw - (hl + hw);
          expect(fromStart).toBe(on ? 20 : 4);
          expect(tw - hw - fromStart).toBe(on ? 4 : 20);
        });
      }
    }
  }
});

// #1082: a margin class goes around the whole control. The classes are the consumer's, so the test brings their CSS.
const MARGIN_CSS = '@layer rop.utilities { .m-2 { margin: 8px } .ms-4 { margin-inline-start: 16px } .mt-2 { margin-top: 8px } }';
const MARGINS = [
  { name: 'm-2', args: 'className:m-2', gaps: { start: 8, end: 8, top: 8, bottom: 8 } },
  { name: 'ms-4 mt-2', args: 'className:ms-4 mt-2', gaps: { start: 16, end: 0, top: 8, bottom: 0 } },
];
const ROWS = ['off-bare', 'off-labelled', 'on-bare', 'on-labelled'];

const openMargin = async (page: Page, args: string, dir: 'ltr' | 'rtl') => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no transition: the thumb is at rest when measured
  await gotoStory(page, STORY('margin'), args);
  await page.addStyleTag({ content: MARGIN_CSS });
  await page.evaluate((d) => (document.documentElement.dir = d), dir);
};

/** Of one row of the Margin story: the room around the control, and its parts as [start, top, width, height] in its box. */
const marginRow = (page: Page, row: string) =>
  page.getByTestId(row).evaluate((el) => {
    const rtl = getComputedStyle(el).direction === 'rtl';
    const rect = (node: Element) => {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
      return { start: rtl ? -right : left, end: rtl ? -left : right, top, bottom, width, height };
    };
    const round = (n: number) => Math.round(n * 100) / 100 + 0; // `+ 0`: no negative zero
    const [before, label, after] = Array.from(el.children, rect);
    const own = rect(el);
    const part = (node: Element | null) => {
      if (!node) return null;
      const r = rect(node);
      return [r.start - label!.start, r.top - label!.top, r.width, r.height].map(round);
    };
    const input = el.querySelector('input')!;
    return {
      gaps: {
        start: round(label!.start - before!.end),
        end: round(after!.start - label!.end),
        top: round(label!.top - own.top),
        bottom: round(own.bottom - label!.bottom),
      },
      parts: { track: part(input), thumb: part(input.nextElementSibling), text: part(el.querySelector('label > :nth-child(2)')) },
    };
  });

test.describe('margin classes (#1082)', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    for (const { name, args, gaps } of MARGINS) {
      test(`${name}, ${dir}: the margin is around the control, whose parts stay where they are`, async ({ page }) => {
        await openMargin(page, 'className:no-margin', dir);
        const plain = [];
        for (const row of ROWS) plain.push(await marginRow(page, row));
        await openMargin(page, args, dir);
        for (const [i, row] of ROWS.entries()) {
          const { gaps: plainGaps, parts: plainParts } = plain[i]!;
          const now = await marginRow(page, row);
          expect(plainGaps, `${row}, without a margin`).toEqual({ start: 0, end: 0, top: 0, bottom: 0 });
          expect(now.gaps, row).toEqual(gaps);
          expect(now.parts, row).toEqual(plainParts);
          const [start, top, width, height] = now.parts.track as [number, number, number, number];
          expect([start, width, height], `${row}: track`).toEqual([0, 40, 24]);
          // `top + 4` rounded as the measures are (to 0.01px), so that a sum such as 4.19 + 4 is not 8.190000000000001.
          expect(now.parts.thumb, `${row}: thumb, 4px inside the track`).toEqual([row.startsWith('on') ? 20 : 4, Math.round((top + 4) * 100) / 100, 16, 16]);
          expect(now.parts.text === null, row).toBe(row.endsWith('bare'));
        }
      });
    }

    test(`${dir}: with a margin a long label still wraps inside a narrow column`, async ({ page }) => {
      await openMargin(page, 'className:m-2', dir);
      const narrow = page.getByTestId('narrow');
      await expectNoHorizontalOverflow(narrow);
      const outer = (await narrow.boundingBox())!;
      const label = (await narrow.locator('label').boundingBox())!;
      expect([label.x - outer.x, label.width]).toEqual([8, outer.width - 16]);
    });
  }

  test('the focus line is around track and label, or around the track alone', async ({ page }) => {
    await openMargin(page, 'className:m-2', 'ltr');
    await expectLabelFocusLine(page.getByTestId('on-labelled').getByRole('switch'));
    await expectFocusRingInside(page.getByTestId('on-bare').getByRole('switch'), { allowOutset: 2 });
  });
});
