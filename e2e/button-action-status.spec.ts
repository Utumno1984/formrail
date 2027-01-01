import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { VIEWPORTS } from './helpers/viewports';

// `actionStatus` on Button: what only a browser can tell. How the slot is drawn decides the first two tests: the Object
// Page finds an icon-only button by its direct `svg` child, and a press is lost when its target leaves the page.

const STATUSES = ['idle', 'pending', 'success', 'error', 'partial'] as const;
const FIXTURES = 'internal-buttonactionstatusfixtures--';

const setStatus = (page: Page, status: (typeof STATUSES)[number]) =>
  page.evaluate(async (detail) => {
    window.dispatchEvent(new CustomEvent('rop-status', { detail }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, status);
const counts = (page: Page) => page.getByTestId('counts');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('one box in every state: an icon-only button in the header and the footer of an Object Page on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoStory(page, `${FIXTURES}page`);
  const boxes = () =>
    page.locator('#storybook-root button:visible').evaluateAll((all) =>
      all.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  const rest = await boxes();
  expect(rest).toHaveLength(6);
  for (const where of ['header', 'footer']) expect((await button(page, `Delete, ${where}`).boundingBox())!.width).toBe(36);
  for (const status of STATUSES) {
    await setStatus(page, status);
    await expect(page.locator('button[aria-busy="true"]')).toHaveCount(status === 'pending' ? 2 : 0);
    for (const [i, box] of (await boxes()).entries())
      for (const [j, value] of box.entries()) expect(Math.abs(value - rest[i]![j]!), `${status}, button ${i}`).toBeLessThanOrEqual(0.5);
  }
});

for (const name of ['Archive', 'Delete']) {
  test(`a press that starts on the shape is a click, though the shape changes before the release: ${name} @engines`, async ({ page }) => {
    await gotoStory(page, `${FIXTURES}activation`);
    await setStatus(page, 'success');
    const shape = (await button(page, name).locator('svg').boundingBox())!;
    // On the stroke of the check, not only inside the box of the shape.
    await page.mouse.move(shape.x + (shape.width * 11) / 24, shape.y + (shape.height * 15.5) / 24);
    await page.mouse.down();
    await setStatus(page, 'idle');
    await page.mouse.up();
    await expect(counts(page)).toHaveText('runs 1, card 0');
  });
}

test('pending ignores every activation, and what contains the button does not get the click @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  const archive = button(page, 'Archive');
  await archive.focus();
  await setStatus(page, 'pending');
  await expect(archive).toBeFocused();
  await expect(archive).toHaveAttribute('aria-disabled', 'true');
  // `force`: Playwright counts `aria-disabled` as not enabled. The mouse events are real.
  await archive.click({ force: true });
  await archive.dblclick({ force: true });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(archive).toBeFocused();
  await expect(counts(page)).toHaveText('runs 0, card 0');
  await expectNoA11yViolations(page);
  await setStatus(page, 'error');
  await page.keyboard.press('Space');
  await expect(counts(page)).toHaveText('runs 1, card 0');
});

test('pending ignores a tap, which opens no hint @touch', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  await setStatus(page, 'pending');
  await button(page, 'Archive').tap({ force: true });
  await expect(counts(page)).toHaveText('runs 0, card 0');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await setStatus(page, 'success');
  await button(page, 'Archive').tap();
  await expect(counts(page)).toHaveText('runs 1, card 0');
});

test('a held Enter runs once; a new press runs again @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  await button(page, 'Archive').focus();
  await page.keyboard.down('Enter');
  await expect(counts(page)).toHaveText('runs 1, card 0');
  for (const status of ['pending', 'success', 'error'] as const) {
    await setStatus(page, status);
    await page.keyboard.down('Enter'); // a repeat: the key is still down
  }
  await page.keyboard.up('Enter');
  await expect(counts(page)).toHaveText('runs 1, card 0');
  await page.keyboard.press('Enter');
  await expect(counts(page)).toHaveText('runs 2, card 0');
});

test('a container sees every key released that it saw pressed, and no other @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}keys`);
  const held = page.getByTestId('held');
  const events = page.getByTestId('events');
  await button(page, 'Archive').focus();
  // The click of this Enter sets `pending` before the release.
  await page.keyboard.press('Enter');
  await expect(button(page, 'Archive')).toHaveAttribute('aria-busy', 'true');
  await expect(events).toHaveText('down:Enter up:Enter');
  // Pressed and released while pending, then pressed while pending and released after the outcome.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.keyboard.down('Space');
  await setStatus(page, 'success');
  await page.keyboard.up('Space');
  await expect(events).toHaveText('down:Enter up:Enter');
  await expect(held).toHaveText('held:');
  // Pressed before `pending`, which comes from outside, and released after.
  await setStatus(page, 'idle');
  await page.keyboard.down('Space');
  await setStatus(page, 'pending');
  await page.keyboard.up('Space');
  await expect(events).toHaveText('down:Enter up:Enter down:Space up:Space');
  await expect(held).toHaveText('held:');
});

test('forms: a pending submit or reset button does nothing; another submit button still sends @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}forms`);
  const sent = page.getByTestId('sent');
  // The click that sets `pending` still sends the form, with the name and value of the button.
  await button(page, 'Save inside').click();
  await expect(sent).toHaveText('inside:save');
  await expect(button(page, 'Save inside')).toHaveAttribute('aria-busy', 'true');
  await button(page, 'Save inside').click({ force: true });
  await page.getByLabel('Name inside').fill('Ada');
  await page.getByLabel('Name inside').press('Enter');
  await button(page, 'Reset').click({ force: true });
  await expect(page.getByLabel('Name inside')).toHaveValue('Ada');
  await page.getByLabel('Name linked').press('Enter');
  await button(page, 'Save linked').click({ force: true });
  await expect(sent).toHaveText('inside:save');
  // Enter goes through the first submit button of the form, which is not the pending one.
  await page.getByLabel('Name second').press('Enter');
  await expect(sent).toHaveText('inside:save second:draft');
});

test('the play function of the Playground passes at rest and while pending', async ({ page }) => {
  await expectPlayToPass(page, 'primitives-button--playground', 'actionStatus:success');
  await expectPlayToPass(page, 'primitives-button--playground', 'actionStatus:pending');
});

const box = (all: Element[]) =>
  all.map((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { name: el.getAttribute('aria-label') ?? el.textContent ?? '', values: [x, y, width, height] };
  });

for (const [viewport, width, height] of VIEWPORTS) {
  test(`one box in every state: every variant, size and layout, and the neighbours, at ${viewport}, also with text at 200%`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoStory(page, `${FIXTURES}geometry`);
    const all = page.locator('#storybook-root :is(button, [data-neighbour])');
    const textHeights: number[] = [];
    for (const font of ['100%', '200%']) {
      await setStatus(page, 'idle');
      await page.evaluate(async (size) => {
        document.documentElement.style.fontSize = size;
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }, font);
      textHeights.push((await page.getByTestId('primary-md').boundingBox())!.height);
      const rest = await all.evaluateAll(box);
      expect(rest.length).toBeGreaterThan(40);
      // The two-line case is one: taller than a button of one line.
      expect((await page.getByTestId('two-lines').boundingBox())!.height).toBeGreaterThan(textHeights.at(-1)!);
      for (const status of STATUSES) {
        await setStatus(page, status);
        await expect(page.locator('button[aria-busy="true"]')).toHaveCount(status === 'pending' ? await page.locator('#storybook-root button').count() : 0);
        const moved = (await all.evaluateAll(box)).flatMap(({ name, values }, i) =>
          values.some((value, j) => Math.abs(value - rest[i]!.values[j]!) > 0.5) ? [`${name}: ${rest[i]!.values} -> ${values}`] : [],
        );
        expect(moved, `${status}, text at ${font}`).toEqual([]);
        // The slot is at the inline start, unmirrored.
        const rtl = page.getByTestId('rtl');
        const [button, shape] = [(await rtl.boundingBox())!, (await rtl.locator('svg').boundingBox())!];
        expect(shape.x + shape.width / 2, status).toBeGreaterThan(button.x + button.width / 2);
        // The spinner turns; every other shape has no transform of its own.
        if (status !== 'pending') expect(await rtl.locator('svg').evaluate((el) => getComputedStyle(el).transform), status).toBe('none');
      }
    }
    expect(textHeights[1]).toBeGreaterThan(textHeights[0]! * 1.4);
  });
}

const paint = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((el) => {
    const { color, backgroundColor, borderTopColor, opacity } = getComputedStyle(el);
    return { color, backgroundColor, borderTopColor, opacity };
  });

test('pending has the colours of the button at rest, also under the pointer', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}geometry`);
  for (const variant of ['primary', 'secondary', 'ghost', 'danger']) {
    const id = `${variant}-md`;
    await page.mouse.move(0, 0);
    await setStatus(page, 'idle');
    await settleMotion(page);
    const rest = await paint(page, id);
    await page.getByTestId(id).hover();
    await settleMotion(page);
    expect(await paint(page, id), `${variant}: the hover changes something at rest`).not.toEqual(rest);
    await setStatus(page, 'pending');
    await settleMotion(page);
    expect(await paint(page, id), variant).toEqual(rest);
  }
});

test('forced colours: the four shapes are drawn in the colour of the button, never GrayText while pending', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, `${FIXTURES}geometry`);
  const grayText = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'GrayText';
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  for (const status of STATUSES.slice(1)) {
    await setStatus(page, status);
    await settleMotion(page);
    for (const variant of ['primary', 'secondary', 'ghost', 'danger']) {
      const button = page.getByTestId(`${variant}-md`);
      const shape = button.locator('svg');
      await expect(shape, `${status} ${variant}`).toBeVisible();
      const drawn = await shape.evaluate((el) => {
        const surface = document.createElement('span');
        surface.style.color = 'ButtonFace';
        document.body.appendChild(surface);
        const face = getComputedStyle(surface).color;
        surface.remove();
        return { stroke: getComputedStyle(el).stroke, colour: getComputedStyle(el.parentElement!).color, face };
      });
      expect(drawn.stroke, `${status} ${variant}`).toBe(drawn.colour);
      expect(drawn.stroke, `${status} ${variant}`).not.toBe(drawn.face);
      if (status === 'pending') expect(drawn.colour, variant).not.toBe(grayText);
    }
  }
});

test('reduced motion: the spinner is there and does not turn', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}geometry`);
  await setStatus(page, 'pending');
  const shape = page.getByTestId('primary-md').locator('svg');
  const animation = () => shape.evaluate((el) => getComputedStyle(el).animationName);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await animation()).toBe('rop-spinner');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await animation()).toBe('none');
  await expect(shape).toBeVisible();
  expect((await shape.boundingBox())!.width).toBe(16);
});

test('a dialog closed with Escape while its button is pending gives the focus back to its opener, pending too', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}in-dialog`);
  await button(page, 'Edit').click();
  const dialog = page.getByRole('dialog', { name: 'Record 42' });
  const save = dialog.getByRole('button', { name: 'Save' });
  await save.focus();
  await setStatus(page, 'pending');
  await expect(save).toBeFocused();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button(page, 'Edit')).toHaveAttribute('aria-busy', 'true');
  await expect(button(page, 'Edit')).toBeFocused();
});

test('the play function of ActionStates and of AsyncAction, with either outcome first, passes', async ({ page }) => {
  await gotoStory(page, 'primitives-button--action-states');
  await expectNoA11yViolations(page);
  await expectPlayToPass(page, 'primitives-button--async-action');
  await expectPlayToPass(page, 'primitives-button--async-action', 'outcome:error');
});
