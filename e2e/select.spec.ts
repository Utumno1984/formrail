import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `forms-select--${name}`;
// By role attribute, not `getByRole`: while the list is open Radix marks everything outside it
// `aria-hidden`, the trigger included, and the accessibility tree no longer lists it.
const combobox = (page: Page): Locator => page.locator('[role="combobox"]');
const listbox = (page: Page): Locator => page.getByRole('listbox');

/** The open list fits the viewport. */
async function openedListHasNoOverflow(page: Page): Promise<void> {
  const box = (await listbox(page).boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
}

// The stories with a play function end in a known state (several with the list open); the tests
// that drive the real keyboard and mouse from a clean start use `manual`, which has no play.

test.describe('Forms/Select: stories play', () => {
  for (const name of [
    'playground',
    'base',
    'with-error',
    'disabled',
    'forced',
    'unknown-value',
    'inside-sheet',
    'long-list',
    'long-labels',
    'async-load',
    'empty',
    'inside-dialog',
  ]) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('mouse and keyboard', () => {
  test('click opens a portal listbox, a click picks, closes and shows the label', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const trigger = combobox(page);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    // Portal: the listbox is not inside the story root.
    expect(await listbox(page).evaluate((el) => !el.closest('#storybook-root'))).toBe(true);
    await page.getByRole('option', { name: 'Portugal' }).click();
    await expect(listbox(page)).toHaveCount(0);
    await expect(trigger).toHaveText('Portugal');
    await expect(trigger).toBeFocused();
  });

  for (const key of ['Enter', 'Space', 'ArrowDown']) {
    test(`${key} on the focused trigger opens the list`, async ({ page }) => {
      await gotoStory(page, STORY('manual'));
      await combobox(page).focus();
      await page.keyboard.press(key);
      await expect(listbox(page)).toBeVisible();
    });
  }

  test('arrows skip the disabled option, Home/End, typeahead, Enter picks, Escape closes without picking', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    const trigger = combobox(page);
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Italy' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'France' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Spain' })).toBeFocused(); // Germany skipped
    await page.keyboard.press('End');
    await expect(page.getByRole('option', { name: 'Austria' })).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByRole('option', { name: 'Italy' })).toBeFocused();
    await page.keyboard.type('po');
    await expect(page.getByRole('option', { name: 'Portugal' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(trigger).toHaveText('Select');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Italy' })).toBeFocused();
    await page.keyboard.type('fr');
    await expect(page.getByRole('option', { name: 'France' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveText('France');
  });

  test('the disabled option cannot be picked with the mouse', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await combobox(page).click();
    await page.getByRole('option', { name: 'Germany' }).click({ force: true });
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(combobox(page)).toHaveText('Select');
  });

  test('the current option shows the decorative check and aria-selected', async ({ page }) => {
    await expectPlayToPass(page, STORY('base')); // ends with the list open
    const selected = page.getByRole('option', { name: 'France' });
    await expect(selected).toHaveAttribute('aria-selected', 'true');
    await expect(selected.locator('svg')).toHaveCount(1);
    await expect(selected.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('option', { name: 'Italy' }).locator('svg')).toHaveCount(0);
  });
});

test.describe('no echo', () => {
  test('a value set from outside after the mount never calls onValueChange', async ({ page }) => {
    // Records the story's Actions events from before the play function runs ("Load data" is clicked there).
    await page.addInitScript(() => {
      const w = window as unknown as {
        __actions: unknown[];
        __STORYBOOK_ADDONS_CHANNEL__?: { on: (e: string, cb: (p: unknown) => void) => void };
      };
      w.__actions = [];
      const timer = setInterval(() => {
        if (!w.__STORYBOOK_ADDONS_CHANNEL__) return;
        clearInterval(timer);
        w.__STORYBOOK_ADDONS_CHANNEL__.on('storybook/actions/action-event', (p) => w.__actions.push(p));
      }, 1);
    });
    await expectPlayToPass(page, STORY('async-load')); // ends with the list open
    const actions = () => page.evaluate(() => (window as unknown as { __actions: unknown[] }).__actions.length);
    await expect(combobox(page)).toHaveText('Spain');
    expect(await actions()).toBe(0);
    // A real pick afterwards is reported: the probe does work.
    await page.getByRole('option', { name: 'Italy' }).click();
    await expect(combobox(page)).toHaveText('Italy');
    await expect.poll(actions).toBe(1);
  });
});

test.describe('inside a Dialog', () => {
  test('the options are above the overlay (elementFromPoint), a pick leaves the dialog open, Escape closes the list first', async ({ page }) => {
    await expectPlayToPass(page, STORY('inside-dialog')); // ends with the list open
    const dialog = page.getByRole('dialog', { name: 'Edit supplier' });
    const trigger = combobox(page);
    const options = page.getByRole('option');
    const count = await options.count();
    expect(count).toBe(6);
    for (let i = 0; i < count; i += 1) {
      const hit = await options.nth(i).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!top && el.contains(top);
      });
      expect(hit, `option ${i} is not the topmost element at its centre`).toBe(true);
    }
    await page.getByRole('option', { name: 'Spain' }).click();
    await expect(listbox(page)).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(trigger).toHaveText('Spain');

    await trigger.click();
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('the popover wrapper is on the popover level, above the modal level, with no literal z-index', async ({ page }) => {
    await expectPlayToPass(page, STORY('inside-dialog')); // ends with the list open
    const z = await page.evaluate(() => {
      const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      const list = document.querySelector('[role="listbox"]')!;
      const wrapper = list.closest('[data-radix-popper-content-wrapper]') as HTMLElement;
      const modal = document.querySelector('[role="dialog"]') as HTMLElement;
      return {
        wrapper: getComputedStyle(wrapper).zIndex,
        modal: getComputedStyle(modal).zIndex,
        popoverToken: css('--z-index-rop-popover'),
        modalToken: css('--z-index-rop-modal'),
      };
    });
    expect(z.popoverToken).not.toBe('');
    expect(z.wrapper).toBe(z.popoverToken);
    expect(z.modal).toBe(z.modalToken);
    expect(Number(z.wrapper)).toBeGreaterThan(Number(z.modal));
  });
});

test.describe('Field states', () => {
  test('disabled: not focusable and not openable', async ({ page }) => {
    await expectPlayToPass(page, STORY('disabled'));
    const trigger = combobox(page);
    await expect(trigger).toBeDisabled();
    await trigger.click({ force: true });
    await page.keyboard.press('Tab');
    await expect(trigger).not.toBeFocused();
    await expect(listbox(page)).toHaveCount(0);
  });

  test('forced: focusable, shows the value, never opens (click, Enter, Space, arrows, typeahead), reason described', async ({ page }) => {
    await expectPlayToPass(page, STORY('forced')); // tabs onto the trigger and tries to open it
    const trigger = combobox(page);
    await trigger.focus();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText('Italy');
    for (const key of ['Enter', 'Space', 'ArrowDown', 'ArrowUp', 'f', 'r']) {
      await page.keyboard.press(key);
      await expect(listbox(page)).toHaveCount(0);
    }
    await trigger.click();
    await expect(listbox(page)).toHaveCount(0);
    await expect(trigger).toHaveText('Italy');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    const describedBy = await trigger.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText('Set by the master agreement.');
  });
});

test.describe('geometry', () => {
  test('long list: the list scrolls inside a declared maximum height, the selected option is visible', async ({ page }) => {
    await expectPlayToPass(page, STORY('long-list')); // ends with the list open
    const info = await page.locator('[data-radix-select-viewport]').evaluate((el) => ({
      scrolls: el.scrollHeight > el.clientHeight,
      height: el.getBoundingClientRect().height,
    }));
    expect(info.scrolls).toBe(true);
    expect(info.height).toBeLessThanOrEqual(21 * 16);
    await expect(page.getByRole('option', { name: 'Customer 150' })).toBeInViewport();
    await openedListHasNoOverflow(page);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
  });

  test('long labels: the trigger stays within the Field and truncates', async ({ page }) => {
    await expectPlayToPass(page, STORY('long-labels')); // ends with the list open
    const trigger = combobox(page);
    const t = (await trigger.boundingBox())!;
    const f = (await trigger.locator('xpath=..').boundingBox())!;
    expect(t.width).toBeLessThanOrEqual(f.width + 0.5);
    expect(await page.locator('[role="combobox"] > span').first().evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await openedListHasNoOverflow(page);
  });

  test('near the bottom edge the list stays inside the viewport', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await page.setViewportSize({ width: 600, height: 260 });
    await combobox(page).click();
    await openedListHasNoOverflow(page);
  });
});

test.describe('accessibility', () => {
  test('axe: no violations with the list closed and open', async ({ page }) => {
    await gotoStory(page, STORY('manual'));
    await expectNoA11yViolations(page);
    await combobox(page).click();
    await expect(listbox(page)).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('axe: no violations with no options; the emptyLabel is a disabled option that is never picked', async ({ page }) => {
    await expectPlayToPass(page, STORY('empty'));
    // The play function ends with the list closed; the gestures below start from there.
    await expect(listbox(page)).toHaveCount(0);
    const trigger = combobox(page);
    await trigger.click();
    const list = listbox(page);
    await expect(list).toBeVisible();
    await expect(list.getByRole('option')).toHaveCount(1);
    const empty = list.getByRole('option', { name: 'No countries available', disabled: true });
    await expect(empty).toBeVisible();
    await expectNoA11yViolations(page);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    // `force`: Playwright never clicks an aria-disabled node on its own; a user still can.
    await empty.click({ force: true });
    await expect(list).toBeVisible();
    await expect(empty).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText('Select a country');
  });
});

// #1112: the options of a Select mount at its first focus or pointer, not before. The fixture puts
// two Selects in a native form: the option count of Radix's hidden native `<select>` tells whether
// the options are mounted.
test.describe('options mounted when first needed (#1112)', () => {
  const FIXTURE = 'internal-selectfirstusefixture--manual';
  const OPTIONS = [
    { value: 'it', label: 'Italy' },
    { value: 'fr', label: 'France' },
    { value: 'de', label: 'Germany', disabled: true },
    { value: 'es', label: 'Spain' },
    { value: 'pt', label: 'Portugal' },
    { value: 'at', label: 'Austria' },
  ];
  const country = (page: Page): Locator => page.getByTestId('country').locator('[role="combobox"]');
  const mountedOptions = (page: Page, testId: 'country' | 'currency') =>
    page.getByTestId(testId).locator('select option[value]:not([value=""])').count();
  const changes = (page: Page): Locator => page.locator('output[aria-label="Changes"]');
  const note = (page: Page) => page.getByRole('textbox', { name: 'Note' });

  async function openFixture(page: Page): Promise<void> {
    await gotoStory(page, FIXTURE);
    await expect(country(page)).toHaveText('Select a country');
    expect(await mountedOptions(page, 'country')).toBe(0);
    expect(await mountedOptions(page, 'currency')).toBe(0);
  }

  /** The list is open with every option, the selected one marked and focused. */
  async function expectFullList(page: Page, selected: string): Promise<void> {
    await expect(listbox(page)).toBeVisible();
    await expect(page.getByRole('option')).toHaveCount(OPTIONS.length);
    const option = page.getByRole('option', { name: selected });
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(option).toBeFocused();
  }

  test('typeahead on an untouched closed Select right after Tab', async ({ page }) => {
    await openFixture(page);
    await note(page).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('f');
    await expect(country(page)).toBeFocused();
    await expect(country(page)).toHaveText('France');
    await expect(changes(page)).toHaveText('fr');
    await expect(listbox(page)).toHaveCount(0);
  });

  test('typeahead right after a scripted focus()', async ({ page }) => {
    await openFixture(page);
    await country(page).focus();
    await page.keyboard.press('s');
    await expect(country(page)).toHaveText('Spain');
    await expect(changes(page)).toHaveText('es');
  });

  test('a key in the same task as the very first scripted focus() picks at once', async ({ page }) => {
    await openFixture(page);
    await page.evaluate(() => {
      const trigger = document.querySelector<HTMLElement>('[data-testid="country"] [role="combobox"]')!;
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
    });
    await expect(country(page)).toHaveText('Austria');
    await expect(changes(page)).toHaveText('at');
  });

  // A grid that opens a cell editor replays the key from inside an effect: no render (and no
  // possible flush) between the focus and the key.
  for (const kind of ['useEffect', 'useLayoutEffect'] as const) {
    test(`a focus and a key sent from inside a ${kind} pick at once, before and after the options mount`, async ({ page }) => {
      const logged: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') logged.push(m.text());
      });
      page.on('pageerror', (e) => logged.push(String(e)));
      await openFixture(page);
      await page.getByRole('textbox', { name: 'Effect key' }).fill('a');
      await page.getByRole('button', { name: `Focus and key from ${kind}` }).click();
      await expect(country(page)).toBeFocused();
      await expect(country(page)).toHaveText('Austria');
      await expect(changes(page)).toHaveText('at');
      await expect(listbox(page)).toHaveCount(0);
      expect(await mountedOptions(page, 'country')).toBe(OPTIONS.length);
      expect(await mountedOptions(page, 'currency')).toBe(0);
      // Once mounted, Radix's own typeahead (after its one-second search buffer).
      await page.waitForTimeout(1100);
      await page.getByRole('textbox', { name: 'Effect key' }).fill('f');
      await page.getByRole('button', { name: `Focus and key from ${kind}` }).click();
      await expect(country(page)).toHaveText('France');
      await expect(changes(page)).toHaveText('at fr');
      expect(logged).toEqual([]);
    });
  }

  // The consumer's onValueChange renders synchronously (flushSync): the options mount in the middle of the
  // key, between this component's search and Radix's, and the key must still pick once.
  test('a key sent from a click handler, with a synchronous render in onValueChange, picks once', async ({ page }) => {
    const logged: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') logged.push(m.text());
    });
    page.on('pageerror', (e) => logged.push(String(e)));
    await openFixture(page);
    const destination = page.getByTestId('destination').locator('[role="combobox"]');
    const destinationChanges = page.locator('output[aria-label="Destination changes"]');
    await page.getByRole('button', { name: 'Focus and key from a click' }).click();
    await expect(destination).toBeFocused();
    await expect(destination).toHaveText('Sweden');
    await expect(destinationChanges).toHaveText('se');
    await expect(listbox(page)).toHaveCount(0);
    expect(logged).toEqual([]);
  });

  for (const gesture of ['click', 'Enter', 'Space', 'ArrowDown'] as const) {
    test(`an untouched Select opens its full list at the first ${gesture}`, async ({ page }) => {
      await openFixture(page);
      await page.getByRole('button', { name: 'Outside: Spain' }).click();
      await expect(country(page)).toHaveText('Spain');
      expect(await mountedOptions(page, 'country')).toBe(0);
      if (gesture === 'click') {
        await country(page).click();
      } else {
        await country(page).focus();
        await page.keyboard.press(gesture);
      }
      await expectFullList(page, 'Spain');
      await expect(changes(page)).toHaveText('');
      expect(await mountedOptions(page, 'currency')).toBe(0);
    });
  }

  test('a tap on an untouched Select opens the full list @touch', async ({ page }) => {
    await openFixture(page);
    await page.getByRole('button', { name: 'Outside: Spain' }).tap();
    await expect(country(page)).toHaveText('Spain');
    expect(await mountedOptions(page, 'country')).toBe(0);
    await country(page).tap();
    await expectFullList(page, 'Spain');
    await page.getByRole('option', { name: 'Austria' }).tap();
    await expect(country(page)).toHaveText('Austria');
    await expect(changes(page)).toHaveText('at');
  });

  test('the trigger box does not change when the options mount', async ({ page }) => {
    await openFixture(page);
    const before = await country(page).boundingBox();
    await country(page).hover();
    await expect.poll(() => mountedOptions(page, 'country')).toBe(OPTIONS.length);
    expect(await country(page).boundingBox()).toEqual(before);
    await country(page).focus();
    expect(await country(page).boundingBox()).toEqual(before);
  });

  // Random gesture sequences on the real fixture, checked after every step against a model of the
  // value, of the `onValueChange` calls and of whether the options are mounted. A failing seed is
  // replayed with SELECT_SEQUENCE_SEED=<seed>.
  test.describe('random gesture sequences', () => {
    test.use({ hasTouch: true });
    const STEPS = 30;
    const seeds = process.env.SELECT_SEQUENCE_SEED ? [Number(process.env.SELECT_SEQUENCE_SEED)] : [1112, 2024, 77];
    const GESTURES = [
      'tab-onto',
      'tab-away',
      'scripted-focus',
      'hover',
      'letter',
      'open-click',
      'open-tap',
      'open-Enter',
      'open-Space',
      'open-ArrowDown',
      'outside-spain',
      'outside-unknown',
      'outside-clear',
      'reset',
      'lock',
      'type-elsewhere',
      'effect-key',
    ] as const;

    function random(seed: number): () => number {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    for (const seed of seeds) {
      test(`seed ${seed}: value, onValueChange and mounting follow the model`, async ({ page }) => {
        test.setTimeout(120_000);
        const next = random(seed);
        const pick = <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
        const model = { value: undefined as string | undefined, changes: [] as string[], mounted: false, locked: false };
        const history: string[] = [];
        const shownText = () =>
          model.value === undefined
            ? 'Select a country'
            : (OPTIONS.find((o) => o.value === model.value)?.label ?? '(no longer available)');
        const trigger = country(page);
        const ensureFocus = async () => {
          if (!(await trigger.evaluate((el) => el === document.activeElement))) await trigger.focus();
        };

        await openFixture(page);
        for (let step = 0; step < STEPS; step += 1) {
          const gesture = pick(GESTURES);
          let detail: string = gesture;
          switch (gesture) {
            case 'tab-onto':
              await note(page).focus();
              await page.keyboard.press('Tab');
              await expect(trigger).toBeFocused();
              model.mounted = true;
              break;
            case 'tab-away':
              if (await trigger.evaluate((el) => el === document.activeElement)) await page.keyboard.press('Tab');
              break;
            case 'scripted-focus':
              await trigger.focus();
              model.mounted = true;
              break;
            case 'hover':
              await trigger.hover();
              model.mounted = true;
              break;
            case 'letter':
            case 'effect-key': {
              const letter = pick(['i', 'f', 'g', 's', 'p', 'a', 'z']);
              if (gesture === 'letter') {
                detail = `letter ${letter}`;
                await ensureFocus();
                await page.keyboard.press(letter);
              } else {
                // Focus and key sent from inside a React effect (no render between the two).
                const kind = pick(['useEffect', 'useLayoutEffect'] as const);
                detail = `effect-key ${letter} (${kind})`;
                await page.getByRole('textbox', { name: 'Effect key' }).fill(letter);
                await page.getByRole('button', { name: `Focus and key from ${kind}` }).click();
                await expect(trigger).toBeFocused();
              }
              model.mounted = true;
              const match = OPTIONS.find((o) => !o.disabled && o.label.toLowerCase().startsWith(letter));
              if (!model.locked && match && match.value !== model.value) {
                model.value = match.value;
                model.changes.push(match.value);
              }
              await page.waitForTimeout(1100); // Radix's typeahead buffer
              break;
            }
            case 'open-click':
            case 'open-tap':
            case 'open-Enter':
            case 'open-Space':
            case 'open-ArrowDown': {
              const how = gesture.slice('open-'.length);
              if (how === 'click') await trigger.click();
              else if (how === 'tap') await trigger.tap();
              else {
                await ensureFocus();
                await page.keyboard.press(how);
              }
              model.mounted = true;
              if (model.locked) {
                await page.waitForTimeout(150);
                await expect(listbox(page), `seed ${seed} step ${step}: a locked Select opened`).toHaveCount(0);
                break;
              }
              const known = OPTIONS.find((o) => o.value === model.value);
              await expect(listbox(page)).toBeVisible();
              await expect(page.getByRole('option')).toHaveCount(OPTIONS.length);
              await expect(page.getByRole('option', { name: known?.label ?? 'Italy' })).toBeFocused();
              for (const option of OPTIONS) {
                await expect(page.getByRole('option', { name: option.label })).toHaveAttribute(
                  'aria-selected',
                  String(option.value === model.value),
                );
              }
              const target = next() < 0.3 ? undefined : pick(OPTIONS);
              detail = `${gesture} -> ${target?.label ?? 'Escape'}`;
              if (target) {
                const option = page.getByRole('option', { name: target.label });
                if (how === 'tap') await option.tap({ force: !!target.disabled });
                else await option.click({ force: !!target.disabled });
                if (target.disabled) {
                  await expect(listbox(page)).toBeVisible();
                  await page.keyboard.press('Escape');
                } else if (target.value !== model.value) {
                  model.value = target.value;
                  model.changes.push(target.value);
                }
              } else {
                await page.keyboard.press('Escape');
              }
              await expect(listbox(page)).toHaveCount(0);
              await expect(trigger).toBeFocused();
              break;
            }
            case 'outside-spain':
              await page.getByRole('button', { name: 'Outside: Spain' }).click();
              model.value = 'es';
              break;
            case 'outside-unknown':
              await page.getByRole('button', { name: 'Outside: unknown' }).click();
              model.value = 'zz';
              break;
            case 'outside-clear':
              await page.getByRole('button', { name: 'Outside: clear' }).click();
              model.value = undefined;
              break;
            case 'reset':
              await page.getByRole('button', { name: 'Reset the form' }).click();
              break;
            case 'lock':
              await page.getByRole('button', { name: model.locked ? 'Unlock' : 'Lock' }).click();
              model.locked = !model.locked;
              break;
            case 'type-elsewhere':
              await note(page).click();
              await page.keyboard.type('x');
              break;
          }
          history.push(detail);
          const where = `seed ${seed} step ${step} (${history.join(', ')})`;
          await expect(trigger, where).toHaveText(shownText());
          await expect(changes(page), where).toHaveText(model.changes.join(' '));
          await expect(listbox(page), where).toHaveCount(0);
          expect(await mountedOptions(page, 'country'), where).toBe(model.mounted ? OPTIONS.length : 0);
          expect(await mountedOptions(page, 'currency'), where).toBe(0);
        }
      });
    }
  });
});
