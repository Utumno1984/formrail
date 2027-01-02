// `labelDisplay="auto"` on Button (#1117). Compact where every pointer is precise and can hover (the desktop profiles, in the three
// engines), icon and text elsewhere: a phone profile, a mouse together with a touch screen, print. Every test first asserts the
// media features it relies on.
import { chromium, devices, expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { keyboardFocus } from './helpers/field-focus';
import { expectPlayToPass, gotoStory } from './helpers/story';

const FIXTURE = 'internal-buttonlabeldisplayfixtures';
const PAIRS = `${FIXTURE}--pairs`;
const CONSUMER = `${FIXTURE}--consumer-classes`;
const SCROLL = `${FIXTURE}--scroll-area`;
const HINTS = `${FIXTURE}--hint-states`;
const STORY = 'primitives-button--adaptive-label';
const SIZES = ['sm', 'md', 'lg'] as const;
const STATES = ['rest', 'pending', 'success', 'pressed', 'trailing'] as const;
const PHONE = devices['Pixel 5'];

const media = (page: Page) =>
  page.evaluate(() => ({
    screen: matchMedia('screen').matches,
    hover: matchMedia('(hover: hover)').matches,
    fine: matchMedia('(pointer: fine)').matches,
    anyCoarse: matchMedia('(any-pointer: coarse)').matches,
  }));
const COMPACT = { screen: true, hover: true, fine: true, anyCoarse: false };
const TOUCH = { screen: true, hover: false, fine: false, anyCoarse: true };
const HYBRID = { screen: true, hover: true, fine: true, anyCoarse: true };

const tooltip = (page: Page) => page.getByRole('tooltip');
const named = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const box = (locator: Locator) =>
  locator.evaluate((el) => {
    const { width, height } = el.getBoundingClientRect();
    return { width, height };
  });
/** The box of the one icon a button shows. */
const iconBox = async (button: Locator) => {
  const icons = button.locator('svg').filter({ visible: true });
  await expect(icons).toHaveCount(1);
  return icons.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const host = el.parentElement!.getBoundingClientRect();
    return { side: width, tall: height, left: x - host.x, top: y - host.y, hostWidth: host.width };
  });
};
/** A pending icon turns, and the box of a turned icon is another one. */
const still = (page: Page) => page.addStyleTag({ content: '* { animation: none !important; }' });
const rootFont = (page: Page, px: number) => page.addStyleTag({ content: `html { font-size: ${px}px !important; }` });

async function expectSquare(button: Locator, side: number, what: string) {
  const { width, height } = await box(button);
  expect(Math.abs(width - height), `${what}: ${width} x ${height}`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(height - side), `${what}: ${height}, expected ${side}`).toBeLessThanOrEqual(0.5);
}

/** Every computed property of a button and of its content, but the private ones. */
const styles = (button: Locator) =>
  button.evaluate((el) =>
    [el, ...el.querySelectorAll('*')].map((node) => {
      const style = getComputedStyle(node);
      return Object.fromEntries([...style].filter((name) => !name.startsWith('--')).map((name) => [name, style.getPropertyValue(name)]));
    }),
  );

/** Text form: the button is the one without the prop, to the last computed property. */
async function expectTextForm(page: Page, what: string) {
  await still(page);
  for (const size of SIZES) {
    for (const state of STATES) {
      const [plain, auto] = [page.getByTestId(`plain-${size}-${state}`), page.getByTestId(`auto-${size}-${state}`)];
      const [own, other] = [await box(auto), await box(plain)];
      expect(own.width, `${what}: ${size} ${state}`).toBeCloseTo(other.width, 1);
      expect(own.height, `${what}: ${size} ${state}`).toBeCloseTo(other.height, 1);
      expect(await styles(auto), `${what}: ${size} ${state}`).toEqual(await styles(plain));
      expect((await box(auto)).width).toBeGreaterThan((await box(auto)).height * 2);
    }
  }
}

test.describe('labelDisplay: the compact form', () => {
  for (const font of [16, 24, 32]) {
    test(`a square as high as the button with its text, root font ${font}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 2600, height: 900 });
      await gotoStory(page, PAIRS);
      expect(await media(page)).toEqual(COMPACT);
      await rootFont(page, font);
      await still(page);
      for (const size of SIZES) {
        const icon = { sm: 20, md: 24, lg: 24 }[size];
        const rest = await iconBox(page.getByTestId(`auto-${size}-rest`));
        for (const state of STATES) {
          const button = page.getByTestId(`auto-${size}-${state}`);
          const plain = await box(page.getByTestId(`plain-${size}-${state}`));
          await expectSquare(button, plain.height, `${size} ${state}`);
          if (font === 16) expect(plain.height).toBe({ sm: 32, md: 36, lg: 44 }[size]);
          const drawn = await iconBox(button);
          expect(drawn, `${size} ${state}: the icon`).toEqual(rest);
          expect([drawn.side, drawn.tall]).toEqual([icon, icon]);
          // In the middle.
          expect(Math.abs(drawn.left * 2 + drawn.side - drawn.hostWidth)).toBeLessThanOrEqual(0.5);
          expect(Math.abs(drawn.top * 2 + drawn.side - drawn.hostWidth)).toBeLessThanOrEqual(0.5);
          await expect(button).toHaveAccessibleName('Hide values');
          await expect(button).toHaveAccessibleDescription('');
        }
      }
    });
  }

  for (const variant of ['primary', 'secondary', 'ghost', 'danger']) {
    test(`only the shape changes: the colours and the focus line of ${variant}, at rest, focused, hovered and pressed @engines`, async ({ page }) => {
      await gotoStory(page, PAIRS);
      expect(await media(page)).toEqual(COMPACT);
      await page.addStyleTag({ content: '* { transition: none !important; animation: none !important; }' });
      const [plain, auto] = [page.getByTestId(`plain-${variant}`), page.getByTestId(`auto-${variant}`)];
      const look = (button: Locator) =>
        button.evaluate((el) => {
          const s = getComputedStyle(el);
          return [s.backgroundColor, s.color, s.borderTopColor, s.borderTopWidth, s.borderTopLeftRadius, s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset];
        });
      const looks: Record<string, string[]>[] = [{}, {}];
      // The keyboard before any press: after one, WebKit and Firefox no longer take the next focus for the keyboard's.
      for (const [index, button] of [plain, auto].entries()) {
        looks[index]!.rest = await look(button);
        await keyboardFocus(page, button);
        looks[index]!.focused = await look(button);
      }
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      for (const [index, button] of [plain, auto].entries()) {
        await button.hover();
        looks[index]!.hovered = await look(button);
        await page.mouse.down();
        looks[index]!.pressed = await look(button);
        await page.mouse.up();
        await page.mouse.move(0, 0);
      }
      expect(looks[1]).toEqual(looks[0]);
      expect(looks[1]!.focused![5], 'a focus line').not.toBe('none');
      expect(looks[1]!.hovered, 'the hover is seen').not.toEqual(looks[1]!.rest);
    });
  }

  test('the square holds with the classes of a consumer in the layer of the library; inline styles and !important win @engines', async ({ page }) => {
    await gotoStory(page, CONSUMER);
    expect(await media(page)).toEqual(COMPACT);
    // What the Tailwind build of an app adds, in the same layer and after the library.
    await page.addStyleTag({
      content: `@layer rop.utilities {
        .w-full { width: 100%; } .min-w-32 { min-width: 8rem; } .px-6 { padding-inline: 1.5rem; } .h-12 { height: 3rem; } .flex-1 { flex: 1; }
        .justify-start { justify-content: flex-start; } .absolute { position: absolute; } .sticky { position: sticky; }
        .w-full\\! { width: 100% !important; max-width: none !important; }
        @media (min-width: 48rem) { .md\\:px-6 { padding-inline: 1.5rem; } }
      }`,
    });
    for (const layout of ['row', 'column', 'grid']) {
      for (const name of ['none', 'w-full', 'min-w-32', 'px-6', 'md:px-6', 'flex-1', 'justify-start']) {
        // In a column `flex-1` is about the height.
        const button = page.getByTestId(`${layout}-${name}`);
        await expectSquare(button, 36, `${layout} ${name}`);
        const drawn = await iconBox(button);
        expect(Math.abs(drawn.left * 2 + drawn.side - 36), `${layout} ${name}: the icon in the middle`).toBeLessThanOrEqual(0.5);
      }
      await expectSquare(page.getByTestId(`${layout}-h-12`), 48, `${layout} h-12`);
    }
    for (const position of ['absolute', 'sticky']) {
      await expect(page.getByTestId(position)).toHaveCSS('position', position);
      await expectSquare(page.getByTestId(position), 36, position);
    }
    expect((await box(page.getByTestId('inline-style'))).width).toBe(200);
    expect((await box(page.getByTestId('important'))).width).toBeGreaterThan(200);
  });

  test('in the actions of an Object Page header, in a narrow window, the square does not stretch @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await gotoStory(page, `${FIXTURE}--in-header`);
    expect(await media(page)).toEqual(COMPACT);
    expect((await box(page.getByTestId('header-plain'))).width, 'the other one takes the line').toBeGreaterThan(200);
    await expectSquare(page.getByTestId('header-auto'), 36, 'header');
  });

  test('the hidden label adds no scroll area, and is not seen @engines', async ({ page }) => {
    // Narrower than where the button is inside its scroll area: a label anchored out of it would make the page scroll.
    await page.setViewportSize({ width: 250, height: 600 });
    await gotoStory(page, SCROLL);
    expect(await media(page)).toEqual(COMPACT);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(250);
    for (const dir of ['ltr', 'rtl']) {
      await page.evaluate((value) => void (document.documentElement.dir = value), dir);
      const area = (id: string) => page.getByTestId(id).evaluate((el) => [el.scrollWidth, el.scrollHeight]);
      expect(await area('scroller-auto'), dir).toEqual(await area('scroller-icon'));
      const label = page.getByTestId('scroller-auto').locator('button > span');
      expect(await box(label)).toEqual({ width: 1, height: 1 });
      await expect(label).toHaveCSS('clip-path', 'inset(50%)');
    }
  });

  test('print: icon and text @engines', async ({ page }) => {
    await gotoStory(page, PAIRS);
    expect(await media(page)).toEqual(COMPACT);
    await page.emulateMedia({ media: 'print' });
    expect(await media(page)).toEqual({ ...COMPACT, screen: false });
    await expectTextForm(page, 'print');
  });

  test('forced colours: the square, its border and its icon, and a hint with a border', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await gotoStory(page, HINTS);
    expect(await media(page)).toEqual(COMPACT);
    const button = named(page, 'Hide values');
    await expectSquare(button, 36, 'forced colours');
    await expect(button).toHaveCSS('border-top-width', '1px');
    await button.hover();
    await expect(tooltip(page)).toHaveText('Hide values');
    await expect(tooltip(page)).not.toHaveCSS('border-top-style', 'none');
  });
});

test.describe('labelDisplay: the hint', () => {
  test.beforeEach(async ({ page }) => {
    await gotoStory(page, HINTS);
    expect(await media(page)).toEqual(COMPACT);
  });
  /** Puts the focus right before a button, so the next Tab reaches it. */
  const tabTo = async (page: Page, name: string) => {
    await named(page, name).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(named(page, name)).toBeFocused();
  };
  const away = async (page: Page) => {
    await page.mouse.move(700, 500, { steps: 3 });
    await expect(tooltip(page)).toHaveCount(0);
  };

  test('hover opens it after the delay, it stays under the pointer, and a click on it does not reach the card @engines', async ({ page }) => {
    await named(page, 'Hide values').hover();
    await expect(tooltip(page)).toHaveText('Hide values');
    const at = (await tooltip(page).boundingBox())!;
    const from = (await named(page, 'Hide values').boundingBox())!;
    expect(at.y + at.height).toBeLessThanOrEqual(from.y);
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 4 });
    await page.waitForTimeout(400);
    await expect(tooltip(page)).toHaveText('Hide values');
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByTestId('card')).toHaveText('0');
    await expect(page.getByTestId('clicks')).toHaveText('0');
    await away(page);
  });

  test('the hint with the label is not on the printed page @engines', async ({ page }) => {
    for (const name of ['Hide values', 'Delete…']) {
      await tabTo(page, name);
      await expect(tooltip(page)).toBeVisible();
      await page.emulateMedia({ media: 'print' });
      // Not drawn. Chromium and WebKit keep the hint open across the change of media; Firefox closes it by itself.
      await expect(page.locator('[data-rop-reason-hint]')).toBeHidden();
      await page.emulateMedia({ media: 'screen' });
      await page.keyboard.press('Escape');
      await expect(tooltip(page)).toHaveCount(0);
    }
  });

  test('Tab opens it at once, Escape, Enter and Space close it @engines', async ({ page }) => {
    for (const [index, key] of ['Escape', 'Enter', 'Space'].entries()) {
      await tabTo(page, 'Hide values');
      await expect(tooltip(page)).toHaveText('Hide values', { timeout: 300 });
      await page.keyboard.press(key);
      await expect(tooltip(page)).toHaveCount(0);
      await expect(named(page, 'Hide values')).toBeFocused();
      await expect(page.getByTestId('clicks')).toHaveText(String(index));
    }
  });

  test('a press cancels the one that waits: it opens again only after the pointer leaves and returns @engines', async ({ page }) => {
    const button = named(page, 'Hide values');
    await page.clock.install();
    await button.hover();
    await page.clock.runFor(200);
    await page.mouse.down();
    await page.mouse.up();
    await page.clock.runFor(800);
    await expect(tooltip(page)).toHaveCount(0);
    const { x, y } = (await button.boundingBox())!;
    await page.mouse.move(x + 8, y + 8, { steps: 3 });
    await page.clock.runFor(800);
    await expect(tooltip(page)).toHaveCount(0);
    await page.mouse.move(700, 500, { steps: 3 });
    await button.hover();
    await page.clock.runFor(600);
    await expect(tooltip(page)).toHaveText('Hide values');
    await page.mouse.down();
    await expect(tooltip(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByTestId('clicks')).toHaveText('2');
  });

  for (const how of ['Escape', 'Enter', 'mouse'] as const) {
    test(`the focus given back by a menu or a dialog closed with ${how} does not open it; Tab away and back does @engines`, async ({ page }) => {
      for (const opener of ['Export', 'Share', 'Settings']) {
        await tabTo(page, opener);
        await expect(tooltip(page)).toHaveText(opener);
        await page.keyboard.press('Enter');
        const panel = page.getByRole(opener === 'Settings' ? 'dialog' : 'menu');
        await expect(panel).toBeVisible();
        await expect(tooltip(page)).toHaveCount(0);
        await settleMotion(page);
        const closer = opener === 'Settings' ? panel.getByRole('button', { name: 'Done' }) : panel.getByRole('menuitem').first();
        if (how === 'Escape') await page.keyboard.press('Escape');
        else if (how === 'mouse') await closer.click();
        else {
          if (opener === 'Settings') {
            await closer.focus();
            await expect(closer).toBeFocused();
          } else await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Enter');
        }
        await expect(panel).toHaveCount(0);
        await expect(named(page, opener)).toBeFocused();
        await page.waitForTimeout(700);
        await expect(tooltip(page), `${opener}, ${how}`).toHaveCount(0);
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        await expect(named(page, opener)).toBeFocused();
        await expect(tooltip(page), `${opener}, back with Tab`).toHaveText(opener);
        await page.keyboard.press('Escape');
      }
    });
  }

  test('not over the open popup of its button, also when the page behind stays active; a side panel is no popup @engines', async ({ page }) => {
    const share = named(page, 'Share');
    await share.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.mouse.move(700, 500, { steps: 3 });
    await share.hover();
    await page.waitForTimeout(800);
    await expect(tooltip(page)).toHaveCount(0);
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await named(page, 'Side panel').hover();
    await expect(tooltip(page)).toHaveText('Side panel');
  });

  test('disabled closes it, and enabled again it does not come back; disabled, none @engines', async ({ page }) => {
    const button = named(page, 'Hide values');
    const flip = () => named(page, 'Switch disabled').evaluate((el: HTMLElement) => el.click());
    await button.hover();
    await expect(tooltip(page)).toHaveText('Hide values');
    await flip();
    await expect(button).toBeDisabled();
    await expect(tooltip(page)).toHaveCount(0);
    await page.mouse.move(700, 500, { steps: 3 });
    await button.hover({ force: true });
    await page.waitForTimeout(800);
    await expect(tooltip(page)).toHaveCount(0);
    await flip();
    await expect(button).toBeEnabled();
    await page.waitForTimeout(800);
    await expect(tooltip(page)).toHaveCount(0);
  });

  test('with a reason: the label and the reason, without the ellipsis; the description is the reason @engines', async ({ page }) => {
    await tabTo(page, 'Delete…');
    await expect(tooltip(page)).toHaveText('Delete: Nothing selected');
    await expect(named(page, 'Delete…')).toHaveAccessibleDescription('Nothing selected');
  });

  test('one at a time, with a Tooltip and with another hint @engines', async ({ page }) => {
    await tabTo(page, 'Hide values');
    await expect(tooltip(page)).toHaveText('Hide values');
    for (const [name, text] of [['Refresh', 'Refresh'], ['Plain', 'A tooltip'], ['Hide values', 'Hide values']] as const) {
      await named(page, name).hover();
      await expect(page.locator('[data-rop-reason-hint]:visible, [data-radix-popper-content-wrapper]:visible').filter({ hasText: text })).toHaveCount(1);
      await expect(page.locator('[data-rop-reason-hint]:visible, [data-radix-popper-content-wrapper]:visible')).toHaveCount(1);
    }
  });

  test('inside a dialog it is above it, and Escape closes the hint alone @engines', async ({ page }) => {
    await named(page, 'Settings').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await settleMotion(page);
    await named(page, 'Reset').hover();
    await expect(tooltip(page)).toHaveText('Reset');
    const on = await tooltip(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(on).toBe(true);
    await page.keyboard.press('Escape');
    await expect(tooltip(page)).toHaveCount(0);
    await expect(dialog).toBeVisible();
  });

  test('it follows its button: a shift of the page, a smaller window, right to left; a scroll closes it', async ({ page }) => {
    const button = named(page, 'Hide values');
    const attached = async (what: string) => {
      await expect(async () => {
        const [b, h] = [(await button.boundingBox())!, (await tooltip(page).boundingBox())!];
        const gap = h.y >= b.y ? h.y - b.y - b.height : b.y - h.y - h.height;
        expect(Math.abs(gap - 6), what).toBeLessThanOrEqual(1);
        expect(h.x, what).toBeGreaterThanOrEqual(8);
        expect(h.x + h.width, what).toBeLessThanOrEqual(page.viewportSize()!.width - 8);
      }).toPass();
    };
    await tabTo(page, 'Hide values');
    await attached('at rest');
    await page.evaluate(() => void (document.body.style.paddingTop = '120px'));
    await attached('content above');
    await page.setViewportSize({ width: 600, height: 400 });
    await attached('a smaller window');
    await page.evaluate(() => void (document.documentElement.dir = 'rtl'));
    await attached('right to left');
    await page.evaluate(() => void (document.body.style.paddingBottom = '2000px'));
    await page.mouse.wheel(0, 60);
    await expect(tooltip(page)).toHaveCount(0);
  });
});

test.describe('labelDisplay: icon and text', () => {
  for (const width of [375, 820]) {
    test(`a phone profile ${width}px wide: the button without the prop, and no hint on a tap`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ ...PHONE, baseURL, viewport: { width, height: 800 } });
      const page = await context.newPage();
      await gotoStory(page, PAIRS);
      expect(await media(page)).toEqual(TOUCH);
      await expectTextForm(page, `${width}px`);

      await gotoStory(page, HINTS);
      expect(await media(page)).toEqual(TOUCH);
      const button = named(page, 'Hide values');
      await button.tap();
      await expect(page.getByTestId('clicks')).toHaveText('1');
      await page.waitForTimeout(700);
      await expect(tooltip(page)).toHaveCount(0);
      // A keyboard on a tablet, and a pen.
      await named(page, 'Switch disabled').focus();
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
      for (const type of ['pointerenter', 'pointerover', 'pointermove']) {
        await button.dispatchEvent(type, { pointerType: 'pen', bubbles: type !== 'pointerenter' });
      }
      await page.waitForTimeout(700);
      await expect(tooltip(page)).toHaveCount(0);
      // The reason still shows, alone.
      await named(page, 'Delete…').tap({ force: true });
      await expect(tooltip(page)).toHaveText('Nothing selected');
      // Still there once the page has settled after the tap.
      await page.waitForTimeout(500);
      await expect(tooltip(page)).toHaveText('Nothing selected');
      await context.close();
    });
  }

  // Chromium takes the input of the machine from these settings at launch (pointer: 2 coarse, 4 fine; hover: 1 none, 2 hover).
  const INPUTS = [
    {
      what: 'a mouse together with a touch screen',
      settings: 'primaryPointerType=4,availablePointerTypes=6,primaryHoverType=2,availableHoverTypes=3',
      expected: HYBRID,
    },
    {
      what: 'a precise pointer that cannot hover, with no touch screen',
      settings: 'primaryPointerType=4,availablePointerTypes=4,primaryHoverType=1,availableHoverTypes=1',
      expected: { screen: true, hover: false, fine: true, anyCoarse: false },
    },
  ];
  for (const { what, settings, expected } of INPUTS) {
    test(`${what}: icon and text, and no hint`, async ({ baseURL }) => {
      const browser: Browser = await chromium.launch({ args: [`--blink-settings=${settings}`] });
      try {
        const page = await (await browser.newContext({ ...devices['Desktop Chrome'], baseURL })).newPage();
        await gotoStory(page, PAIRS);
        expect(await media(page)).toEqual(expected);
        await expectTextForm(page, what);
        await gotoStory(page, HINTS);
        await named(page, 'Hide values').hover();
        await page.waitForTimeout(800);
        await expect(tooltip(page)).toHaveCount(0);
      } finally {
        await browser.close();
      }
    });
  }
});

test.describe('labelDisplay: the AdaptiveLabel story', () => {
  test('its play passes in the compact form, and axe is clean @engines', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    expect(await media(page)).toEqual(COMPACT);
    await expectSquare(named(page, 'Hide values'), 36, 'story');
    await expectNoA11yViolations(page);
  });

  test('its play passes with the text in view, and axe is clean', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...PHONE, baseURL });
    const page = await context.newPage();
    await expectPlayToPass(page, STORY);
    expect(await media(page)).toEqual(TOUCH);
    expect((await box(named(page, 'Hide values'))).width).toBeGreaterThan(80);
    await expectNoA11yViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await context.close();
  });
});
