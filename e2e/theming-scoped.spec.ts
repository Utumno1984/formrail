import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { colourOf, contrastRatio, type ColourProperty } from './helpers/colour';
import { expectPlayToPass, gotoStory } from './helpers/story';

// A base colour redeclared on a wrapper reaches the derived states of everything inside it. A `play`
// function cannot prove this part: `userEvent.hover` does not trigger the CSS `:hover`, and `rop-hover`
// needs `(hover: hover) and (pointer: fine)`. So the mouse here is Playwright's real one, and every
// expected colour is computed from the formula in tokens.css (80% / 62% / 96% of the base + black).
const STORY = 'foundations-theming--scoped-derived-states';

type Rgb = [number, number, number];

const VIOLET: Rgb = [107, 63, 160]; // #6b3fa0
const ERROR: Rgb = [179, 18, 94]; // #b3125e
const SURFACE_SUBTLE: Rgb = [239, 230, 247]; // #efe6f7
const TEXT_MUTED: Rgb = [93, 74, 115]; // #5d4a73
const FOREST: Rgb = [31, 107, 58]; // #1f6b3a

/** `color-mix(in srgb, <base> <percent>%, black)`, in 8-bit channels. */
const shade = (base: Rgb, percent: number): Rgb => base.map((c) => Math.round((c * percent) / 100)) as Rgb;
const hover = (base: Rgb) => shade(base, 80);
const active = (base: Rgb) => shade(base, 62);

// Transitions off: every style is read in its final state.
test.use({ reducedMotion: 'reduce' });

/** Moves away before releasing, so the press never turns into a click that toggles the control. */
async function cancelPress(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

/** Rest, real mouse over, real mouse down: the three colours of one control. */
async function expectStates(
  page: Page,
  target: Locator,
  expected: { rest: Rgb; hover: Rgb; pressed: Rgb },
  property: ColourProperty = 'backgroundColor',
): Promise<void> {
  expect(await colourOf(target, property), 'rest').toEqual(expected.rest);
  await target.hover();
  expect(await colourOf(target, property), 'hover').toEqual(expected.hover);
  await page.mouse.down();
  expect(await colourOf(target, property), 'pressed').toEqual(expected.pressed);
  await cancelPress(page);
}

test.describe('Foundations/Theming: scoped theme and derived states', () => {
  test.beforeEach(async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await page.mouse.move(0, 0);
  });

  test('the story passes axe', async ({ page }) => {
    await expectNoA11yViolations(page);
  });

  test('Button primary and danger: hover and pressed are shades of the scoped colours @engines', async ({ page }) => {
    await expectStates(page, page.getByRole('button', { name: 'Approve', exact: true }), {
      rest: VIOLET,
      hover: hover(VIOLET),
      pressed: active(VIOLET),
    });
    await expectStates(page, page.getByRole('button', { name: 'Delete' }), {
      rest: ERROR,
      hover: hover(ERROR),
      pressed: active(ERROR),
    });
  });

  test('selected Checkbox and Switch: hover and pressed are shades of the scoped primary', async ({ page }) => {
    const violet = { rest: VIOLET, hover: hover(VIOLET), pressed: active(VIOLET) };
    await expectStates(page, page.getByRole('checkbox', { name: 'Paid' }), violet);
    const reminders = page.getByRole('switch', { name: 'Reminders' });
    await expectStates(page, reminders, violet);
    await expectStates(page, reminders, violet, 'borderTopColor');
  });

  test('Breadcrumb: the link text follows the scoped primary on hover and pressed @engines', async ({ page }) => {
    await expectStates(
      page,
      page.getByRole('link', { name: 'Invoices' }),
      { rest: VIOLET, hover: hover(VIOLET), pressed: active(VIOLET) },
      'color',
    );
  });

  test('surface-pressed is computed from the scoped surface-subtle', async ({ page }) => {
    const pressed = shade(SURFACE_SUBTLE, 96);
    await expectStates(page, page.getByRole('button', { name: 'Cancel' }), {
      rest: [255, 255, 255],
      hover: SURFACE_SUBTLE,
      pressed,
    });
    await expectStates(page, page.getByRole('checkbox', { name: 'Disputed' }), {
      rest: [255, 255, 255],
      hover: SURFACE_SUBTLE,
      pressed,
    });
  });

  test('read-only shades follow the scoped neutrals', async ({ page }) => {
    const supplier = page.getByRole('textbox', { name: /Supplier/ });
    expect(await colourOf(supplier, 'backgroundColor')).toEqual(SURFACE_SUBTLE);
    const terms = page.getByRole('checkbox', { name: /Net 30/ });
    expect(await colourOf(terms, 'backgroundColor')).toEqual(SURFACE_SUBTLE);
    const tick = terms.locator('xpath=following-sibling::*').first();
    expect(await colourOf(tick, 'color')).toEqual(TEXT_MUTED);
  });

  test('a theme inside a theme takes the closest scope @engines', async ({ page }) => {
    await expectStates(page, page.getByRole('button', { name: 'Approve nested' }), {
      rest: FOREST,
      hover: hover(FOREST),
      pressed: active(FOREST),
    });
  });

  test('outside the wrapper the default theme is untouched', async ({ page }) => {
    const channels = (token: `--${string}`) => colourOf(page, token) as Promise<Rgb>;
    await expectStates(page, page.getByRole('button', { name: 'Approve outside' }), {
      rest: await channels('--color-rop-blue-600'),
      hover: await channels('--color-rop-blue-700'),
      pressed: await channels('--color-rop-blue-800'),
    });
  });

  test('a derived token set directly on the wrapper wins over the computed shade, only for that state @engines', async ({ page }) => {
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-hover: #123456; }' });
    await expectStates(page, page.getByRole('button', { name: 'Approve', exact: true }), {
      rest: VIOLET,
      hover: [18, 52, 86],
      pressed: active(VIOLET),
    });
    await expectStates(page, page.getByRole('button', { name: 'Approve outside' }), {
      rest: [10, 110, 209],
      hover: hover([10, 110, 209]),
      pressed: active([10, 110, 209]),
    });
  });

  test('a direct override is inherited by a nested theme, until that theme clears it with `initial` @engines', async ({ page }) => {
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-hover: #123456; }' });
    const nested = page.getByRole('button', { name: 'Approve nested' });
    await nested.hover();
    expect(await colourOf(nested, 'backgroundColor')).toEqual([18, 52, 86]);
    await page.mouse.move(0, 0);
    await page.addStyleTag({ content: '[data-testid="nested-theme"] { --color-rop-primary-hover: initial; }' });
    await nested.hover();
    expect(await colourOf(nested, 'backgroundColor')).toEqual(hover(FOREST));
  });

  test('a base override on :root reaches the default theme and leaves the scoped one alone', async ({ page }) => {
    await page.addStyleTag({ content: ':root { --color-rop-primary: #ff0000; }' });
    await expectStates(page, page.getByRole('button', { name: 'Approve outside' }), {
      rest: [255, 0, 0],
      hover: [204, 0, 0],
      pressed: [158, 0, 0],
    });
    await expectStates(page, page.getByRole('button', { name: 'Approve', exact: true }), {
      rest: VIOLET,
      hover: hover(VIOLET),
      pressed: active(VIOLET),
    });
  });

  test('a derived token set directly on :root applies everywhere', async ({ page }) => {
    await page.addStyleTag({ content: ':root { --color-rop-error-hover: #123456; --color-rop-primary-active: #654321; }' });
    const remove = page.getByRole('button', { name: 'Delete' });
    await remove.hover();
    expect(await colourOf(remove, 'backgroundColor')).toEqual([18, 52, 86]);
    const outside = page.getByRole('button', { name: 'Approve outside' });
    await outside.hover();
    await page.mouse.down();
    expect(await colourOf(outside, 'backgroundColor')).toEqual([101, 67, 33]);
    await cancelPress(page);
  });

  test('declared contract: a bare var() of a derived token has no value, the fallback form does @engines', async ({ page }) => {
    const read = (value: string) =>
      page.evaluate((background) => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = background;
        document.body.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      }, value);
    expect(await read('var(--color-rop-primary-hover)')).toBe('rgba(0, 0, 0, 0)');
    expect(await read('var(--color-rop-primary-hover, #123456)')).toBe('rgb(18, 52, 86)');
  });

  test('declared contract: an alias of an unset derived token is ignored, the computed shade stays @engines', async ({ page }) => {
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-active: var(--color-rop-primary-hover); }' });
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    await approve.hover();
    await page.mouse.down();
    expect(await colourOf(approve, 'backgroundColor')).toEqual(active(VIOLET));
    await cancelPress(page);
  });

  test('declared contract: the documented recipe on the element honours overrides and the scope @engines', async ({ page }) => {
    const recipe = 'var(--color-rop-primary-hover, color-mix(in srgb, var(--color-rop-primary) 80%, black))';
    const probe = page.getByTestId('recipe-probe');
    await page.getByTestId('scoped-theme').evaluate((el, background) => {
      const element = document.createElement('div');
      element.dataset.testid = 'recipe-probe';
      element.style.backgroundColor = background;
      el.append(element);
    }, recipe);
    expect(await colourOf(probe, 'backgroundColor')).toEqual(hover(VIOLET));
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-hover: #123456; }' });
    expect(await colourOf(probe, 'backgroundColor')).toEqual([18, 52, 86]);
  });

  test('declared contract: the same formula declared on :root is the original bug for inner scopes @engines', async ({ page }) => {
    await page.addStyleTag({
      content:
        ':root { --my-hover: color-mix(in srgb, var(--color-rop-primary) 80%, black); } ' +
        '[data-testid="scoped-theme"] button { outline: 2px solid var(--my-hover); }',
    });
    const outline = await colourOf(page.getByRole('button', { name: 'Approve', exact: true }), 'outlineColor');
    expect(outline).toEqual(hover([10, 110, 209]));
  });
});

// Text and icons in the primary colour take `--color-rop-primary-text` (#1134). One row per use of the token.
type Step = 'rest' | 'hover' | 'pressed';
type Shade = 'primary' | 'hover' | 'active';

interface Use {
  name: string;
  story: string;
  /** What carries the colour. */
  target: (page: Page) => Locator;
  /** What the mouse goes over and presses, when it is not the target itself. */
  pointer?: (page: Page) => Locator;
  before?: (page: Page) => Promise<void>;
  /** The shade of each state read, in the order rest, hover, pressed. */
  text: Partial<Record<Step, Shade>>;
  /** The shade of the border, drawn in the ink of the text. */
  border?: Shade;
}

const STILL: Use['text'] = { rest: 'primary', hover: 'primary', pressed: 'primary' };
const STEPS: Use['text'] = { rest: 'primary', hover: 'hover', pressed: 'active' };
const ICON: Use['text'] = { rest: 'primary' };
const switcher = (page: Page) => page.getByRole('menu');
const today = (page: Page) => page.locator('[aria-current="date"]').first();

const USES: Use[] = [
  { name: 'Breadcrumb link', story: 'navigation-breadcrumb--playground', target: (p) => p.getByRole('navigation').getByRole('link').first(), text: STEPS },
  { name: 'ghost Button', story: 'primitives-button--overview', target: (p) => p.locator('button.rop-btn-ghost:not(.h-\\[1lh\\]):not(:disabled):not([aria-disabled="true"]):not([style])').filter({ hasText: /\w/ }).first(), text: STILL },
  { name: 'ghost inline Button', story: 'primitives-button--overview', target: (p) => p.getByTestId('inline-button'), text: { rest: 'primary', hover: 'primary', pressed: 'active' } },
  { name: 'link cell', story: 'data-cell-presets--link-no-play', target: (p) => p.getByRole('link', { name: /Brooks Timber/ }), text: { rest: 'hover', hover: 'active', pressed: 'active' } },
  { name: 'app shell navigation, active item', story: 'floorplans-app-shell--example', target: (p) => p.getByRole('navigation').locator('a[aria-current="page"]').first(), text: STILL },
  { name: 'app shell skip link', story: 'floorplans-app-shell--example', target: (p) => p.getByRole('link', { name: /skip to/i }), text: ICON, border: 'primary' },
  { name: 'AppSwitcher trigger icon', story: 'navigation-appswitcher--closed', target: (p) => p.locator('button[aria-haspopup] [class*="text-rop-primary"]').first(), text: ICON },
  { name: 'AppSwitcher item icon', story: 'navigation-appswitcher--menu-open', target: (p) => switcher(p).locator('span.size-5[class*="text-rop-primary"]').first(), text: ICON },
  { name: 'AppSwitcher check mark', story: 'navigation-appswitcher--menu-open', target: (p) => switcher(p).locator('[class*="text-rop-primary"]:not(.size-5)').first(), text: ICON },
  { name: 'AppLauncher tile icon', story: 'navigation-applauncher--apps', target: (p) => p.locator('[data-rop-app-id] > span[class*="text-rop-primary"]').first(), text: ICON },
  { name: 'anchor bar, active link', story: 'floorplans-object-page-anchor-bar--example', target: (p) => p.getByRole('navigation').locator('a[aria-current]').first(), text: STILL },
  { name: 'checked quick filter pill', story: 'data-listreportfilterbar--active-filter', target: (p) => p.getByRole('radio', { name: 'Active' }), text: { rest: 'active', hover: 'active', pressed: 'active' }, border: 'primary' },
  { name: 'Calendar today, not selected', story: 'forms-calendar--manual', target: (p) => today(p).locator('span').first(), pointer: today, text: STILL, border: 'primary' },
  {
    name: 'Calendar open title button',
    story: 'forms-calendar--manual',
    before: async (p) => {
      await p.getByRole('button', { name: /^Choose year/ }).first().click();
      await p.mouse.move(0, 0);
    },
    target: (p) => p.locator('button[aria-expanded="true"]').first(),
    text: ICON,
  },
];

const DEFAULT: Rgb = [10, 110, 209]; // blue-600
const DARK_TEXT: Rgb = [107, 78, 0]; // #6b4e00
const YELLOW: Rgb = [255, 224, 138]; // #ffe08a
const LIGHT_THEME = ':root { --color-rop-primary: #ffe08a; --color-rop-primary-contrast: #1a1a1a; --color-rop-primary-text: #6b4e00; }';
const shadeOf = (base: Rgb, which: Shade): Rgb => (which === 'primary' ? base : which === 'hover' ? hover(base) : active(base));

/** The first opaque background behind an element, the element included. */
const backgroundOf = (target: Locator) =>
  target.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    for (let node: Element | null = el; node; node = node.parentElement) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(node).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a === 255) return [r!, g!, b!];
    }
    return [255, 255, 255];
  });

/** Opens the story of a use, then reads it at each of its states. */
async function eachState(page: Page, use: Use, theme: string, check: (target: Locator, step: Step, shade: Shade) => Promise<void>): Promise<void> {
  await gotoStory(page, use.story);
  if (theme) await page.addStyleTag({ content: theme });
  await page.mouse.move(0, 0);
  await use.before?.(page);
  const target = use.target(page);
  await expect(target).toBeAttached();
  for (const step of ['rest', 'hover', 'pressed'] as const) {
    const shade = use.text[step];
    if (!shade) continue;
    if (step === 'hover') await (use.pointer ?? use.target)(page).hover();
    if (step === 'pressed') await page.mouse.down();
    await check(target, step, shade);
  }
  if (use.text.pressed) await cancelPress(page);
}

test.describe('primary text: the default changes nothing', () => {
  for (const use of USES) {
    test(use.name, async ({ page }) => {
      await eachState(page, use, '', async (target, step, shade) => {
        expect(await colourOf(target, 'color'), step).toEqual(shadeOf(DEFAULT, shade));
        if (use.border) expect(await colourOf(target, 'borderTopColor'), `${step} border`).toEqual(shadeOf(DEFAULT, use.border));
      });
    });
  }
});

test.describe('primary text: a light primary with a dark text', () => {
  for (const use of USES) {
    test(use.name, async ({ page }) => {
      await eachState(page, use, LIGHT_THEME, async (target, step, shade) => {
        const colour = await colourOf(target, 'color');
        expect(colour, step).toEqual(shadeOf(DARK_TEXT, shade));
        // A pressed ghost button is a plate in the ink of its text, with the surface colour for the text.
        const text = (await target.evaluate((el) => getComputedStyle(el).webkitTextFillColor !== getComputedStyle(el).color))
          ? await colourOf(target, 'webkitTextFillColor' as ColourProperty)
          : colour;
        expect(contrastRatio(text, await backgroundOf(target)), `${step} contrast`).toBeGreaterThanOrEqual(4.5);
        if (use.border) expect(await colourOf(target, 'borderTopColor'), `${step} border`).toEqual(shadeOf(DARK_TEXT, use.border));
      });
    });
  }

  test('the primary button keeps its yellow fill', async ({ page }) => {
    await gotoStory(page, 'primitives-button--playground');
    await page.addStyleTag({ content: LIGHT_THEME });
    const primary = page.locator('button.rop-btn-primary').first();
    expect(await colourOf(primary, 'backgroundColor')).toEqual(YELLOW);
    expect(await colourOf(primary, 'color')).toEqual([26, 26, 26]);
  });
});

test.describe('primary text: scopes and fallbacks', () => {
  test.beforeEach(async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await page.mouse.move(0, 0);
  });

  const link = (page: Page) => page.getByRole('link', { name: 'Invoices' });

  /** A span with one of the utilities, added inside a wrapper of the story. */
  async function probe(page: Page, scope: string, utility: string): Promise<Locator> {
    await page.getByTestId(scope).evaluate((el, cls) => {
      const span = document.createElement('span');
      span.className = cls;
      span.dataset.testid = `probe-${cls}`;
      span.textContent = 'probe';
      el.append(span);
    }, utility);
    return page.getByTestId(scope).locator(`:scope > [data-testid="probe-${utility}"]`);
  }

  test('a token set on a wrapper reaches its links at every state, and a nested theme clears it with `initial` @engines', async ({ page }) => {
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-text: #6b4e00; }' });
    // The button first: in WebKit a press that leaves a link starts a link drag, which upsets the next hover.
    await expectStates(page, page.getByRole('button', { name: 'Approve', exact: true }), { rest: VIOLET, hover: hover(VIOLET), pressed: active(VIOLET) });
    await expectStates(page, link(page), { rest: DARK_TEXT, hover: hover(DARK_TEXT), pressed: active(DARK_TEXT) }, 'color');
    const nested = await probe(page, 'nested-theme', 'text-rop-primary-text');
    expect(await colourOf(nested, 'color'), 'inherited').toEqual(DARK_TEXT);
    await page.addStyleTag({ content: '[data-testid="nested-theme"] { --color-rop-primary-text: initial; }' });
    expect(await colourOf(nested, 'color'), 'cleared').toEqual(FOREST);
  });

  test('only primary-hover set: links follow it on hover, and pressed stays a shade of the primary @engines', async ({ page }) => {
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-hover: #123456; }' });
    await expectStates(page, link(page), { rest: VIOLET, hover: [18, 52, 86], pressed: active(VIOLET) }, 'color');
    // The resting link cell is drawn with the hover step of the text.
    expect(await colourOf(await probe(page, 'scoped-theme', 'text-rop-primary-text-hover'), 'color')).toEqual([18, 52, 86]);
  });

  test('only primary-active set: links follow it when pressed @engines', async ({ page }) => {
    await page.addStyleTag({ content: '[data-testid="scoped-theme"] { --color-rop-primary-active: #654321; }' });
    await expectStates(page, link(page), { rest: VIOLET, hover: hover(VIOLET), pressed: [101, 67, 33] }, 'color');
  });

  test('the text states set by a theme win over the fill states @engines', async ({ page }) => {
    await page.addStyleTag({
      content:
        '[data-testid="scoped-theme"] { --color-rop-primary-hover: #ffd54a; --color-rop-primary-active: #ffca1a; ' +
        '--color-rop-primary-text-hover: #123456; --color-rop-primary-text-active: #654321; }',
    });
    await expectStates(page, link(page), { rest: VIOLET, hover: [18, 52, 86], pressed: [101, 67, 33] }, 'color');
  });
});
