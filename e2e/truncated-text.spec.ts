import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass } from './helpers/story';

// Every story has a play function: the tests that drive the real mouse and keyboard start after it
// has finished (it leaves the story clean: nothing open, the pointer away, no focus).
const gotoStory = expectPlayToPass;

const STORY = (name: string) => `data-truncatedtext--${name}`;
const tooltips = (page: Page): Locator => page.getByRole('tooltip');
// Longer than the tooltip delay (500ms): "nothing opened" is not just "not yet".
const SETTLE = 900;

const setWidth = (page: Page, px: number) =>
  page.getByTestId('container').evaluate((el, w) => ((el as HTMLElement).style.width = `${w}px`), px);

test.describe('Data/TruncatedText: stories play', () => {
  for (const name of [
    'playground',
    'block',
    'in-flex-row',
    'not-truncated',
    'in-table-cell',
    'rtl',
    'rich-children',
    'auto-focus',
    'inside-dialog',
    'changes-while-open',
    'shared-provider',
    'changes-while-open-shared-provider',
    'changes-while-open-in-dialog',
  ]) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('geometry', () => {
  test('in a 200px block: never wider than the container, ellipsis, min-width 0 and max-width 100%, no horizontal overflow', async ({ page }) => {
    await gotoStory(page, STORY('block'));
    const text = page.getByTestId('text');
    const box = (await text.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(200);
    const style = await text.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        minWidth: cs.minWidth,
        maxWidth: cs.maxWidth,
        textOverflow: cs.textOverflow,
        overflow: cs.overflowX,
        whiteSpace: cs.whiteSpace,
      };
    });
    expect(style).toEqual({
      minWidth: '0px',
      maxWidth: '100%',
      textOverflow: 'ellipsis',
      overflow: 'hidden',
      whiteSpace: 'nowrap',
    });
    expect(await text.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expectNoHorizontalOverflow(page.getByTestId('container'));
  });

  test('as a flex child it shrinks instead of widening the row', async ({ page }) => {
    await gotoStory(page, STORY('in-flex-row'));
    const container = page.getByTestId('container');
    const widths = await container.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
    await expectNoHorizontalOverflow(container);
    expect(await page.getByRole('button', { name: 'Open' }).isVisible()).toBe(true);
  });

  test('in a fixed-layout table cell the table keeps its width', async ({ page }) => {
    await gotoStory(page, STORY('in-table-cell'));
    const table = (await page.getByTestId('table').boundingBox())!;
    expect(table.width).toBeLessThanOrEqual(320);
    await expectNoHorizontalOverflow(page.getByTestId('table'));
  });

  test('a text with multiple spaces and line breaks stays on one line', async ({ page }) => {
    await gotoStory(page, STORY('block'));
    const text = page.getByTestId('text');
    await text.evaluate((el) => {
      el.textContent = 'uno   due\n\ntre   quattro cinque sei sette otto nove dieci undici dodici tredici';
    });
    const height = await text.evaluate((el) => el.getBoundingClientRect().height);
    const fontSize = await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    // One line: well under two lines of text, whatever the (possibly `normal`) line height.
    expect(height).toBeLessThan(fontSize * 1.8);
  });

  test('rtl: ellipsis on the left (direction rtl, still truncated)', async ({ page }) => {
    await gotoStory(page, STORY('rtl'));
    const text = page.getByTestId('text');
    expect(await text.evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
    expect(await text.evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  });
});

test.describe('hover', () => {
  test('truncated: the tooltip with the full text opens after the delay; not at mount', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'width:120');
    const text = page.getByTestId('text');
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    await text.hover();
    await expect(tooltips(page)).toContainText('Supplier Bianchi', { timeout: 3000 });
    // No duplicate description: the text is the element's own content.
    await expect(text).not.toHaveAttribute('aria-describedby');
    await expect(text).toContainText('awaiting approval');
  });

  test('not truncated: no tooltip, even after the delay', async ({ page }) => {
    await gotoStory(page, STORY('not-truncated'));
    await page.getByTestId('text').hover();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('measured at the gesture: a container shrunk after the mount opens, widened again does not', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'width:600');
    const text = page.getByTestId('text');
    // Fits at mount: 600px holds the whole text? ensure by forcing a wide width first.
    await setWidth(page, 1200);
    await text.hover();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    await page.mouse.move(5, 5);
    await setWidth(page, 120);
    await text.hover();
    await expect(tooltips(page)).toContainText('Supplier Bianchi', { timeout: 3000 });
    await page.mouse.move(5, 5, { steps: 5 });
    await expect(tooltips(page)).toHaveCount(0);
    await setWidth(page, 1200);
    await text.hover();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('a text as wide as its container (no overflow) opens nothing', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'width:600');
    const text = page.getByTestId('text');
    await setWidth(page, 1200);
    // The natural width of the text, rounded up: it just fits.
    const natural = await text.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Math.ceil(range.getBoundingClientRect().width);
    });
    await setWidth(page, natural);
    expect(await text.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
    await text.hover();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('non-string children: plain text of the children, or tooltipContent; empty children open nothing', async ({ page }) => {
    await gotoStory(page, STORY('rich-children'));
    await page.getByTestId('plain').hover();
    await expect(tooltips(page)).toHaveText('Supplier Bianchi & Associates Ltd, registered office in Milan', { timeout: 3000 });
    await page.mouse.move(600, 600, { steps: 8 });
    await expect(tooltips(page)).toHaveCount(0);
    await page.getByTestId('custom').hover();
    await expect(tooltips(page)).toHaveText('Custom description', { timeout: 3000 });
    await page.mouse.move(600, 600, { steps: 8 });
    await expect(tooltips(page)).toHaveCount(0);
    await page.getByTestId('empty').hover({ force: true });
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });
});

test.describe('keyboard and mount', () => {
  test('not a tab stop by default; with tabIndex 0, Tab opens the tooltip and Escape closes it', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'width:120');
    const text = page.getByTestId('text');
    await expect(text).not.toHaveAttribute('tabindex');
    await page.keyboard.press('Tab');
    expect(await text.evaluate((el) => document.activeElement === el)).toBe(false);
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);

    await gotoStory(page, STORY('playground'), 'width:120;tabIndex:0');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('text')).toBeFocused();
    await expect(tooltips(page)).toContainText('Supplier Bianchi');
    await page.keyboard.press('Escape');
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('tabIndex 0 on a text that fits: focus opens nothing', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'width:600;tabIndex:0;children:Short');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('text')).toBeFocused();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('autoFocus on the text and a Dialog that focuses it: nothing opens at mount', async ({ page }) => {
    await gotoStory(page, STORY('auto-focus'));
    await expect(page.getByTestId('text')).toBeFocused();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);

    // The play function opened the dialog, which focused the text.
    await gotoStory(page, STORY('inside-dialog'));
    await expect(page.getByTestId('text')).toBeFocused();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('the text changes while the tooltip is open: it closes when the text no longer overflows', async ({ page }) => {
    await gotoStory(page, STORY('changes-while-open'));
    // The play function already tabbed to the text and blurred it: Tab out of the page and
    // Shift+Tab back is the user's own way to reach it again.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('text')).toBeFocused();
    await expect(tooltips(page)).toContainText('Supplier Bianchi');
    await page.keyboard.press('-');
    await expect(page.getByTestId('text')).toHaveText('Short');
    await expect(tooltips(page)).toHaveCount(0);
  });
});

test.describe('shared TooltipProvider', () => {
  test('a refused opening on a text that fits does not make the next tooltip skip its delay', async ({ page }) => {
    await gotoStory(page, STORY('shared-provider'));
    await page.getByTestId('text').hover();
    await page.waitForTimeout(SETTLE);
    await page.mouse.move(5, 5, { steps: 5 });
    await page.getByRole('button', { name: 'Open' }).hover();
    await page.waitForTimeout(150);
    await expect(tooltips(page)).toHaveCount(0);
    await expect(tooltips(page)).toContainText('Open the detail', { timeout: 3000 });
  });

  test('closing because the text no longer overflows: only that tooltip closes, the provider hears it, no Escape is sent', async ({ page }) => {
    await gotoStory(page, STORY('changes-while-open-shared-provider'));
    await page.evaluate(() => {
      const w = window as unknown as { __escapes: number };
      w.__escapes = 0;
      window.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') w.__escapes++;
      });
    });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('text')).toBeFocused();
    await expect(tooltips(page)).toContainText('Supplier Bianchi');
    await page.keyboard.press('-');
    await expect(page.getByTestId('text')).toHaveText('Short');
    await expect(tooltips(page)).toHaveCount(0);
    await expect(page.getByTestId('text')).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { __escapes: number }).__escapes)).toBe(0);
    // Past the provider's skip window: had the provider not heard the close, the next tooltip
    // would still open with no delay.
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Open' }).hover();
    await page.waitForTimeout(150);
    await expect(tooltips(page)).toHaveCount(0);
    // The independent tooltip still works.
    await expect(tooltips(page)).toContainText('Open the detail', { timeout: 3000 });
  });
});

test.describe('inside a Dialog', () => {
  test('the text stops overflowing under its open tooltip: the Dialog stays open, the focus stays, a later Escape still closes the Dialog', async ({ page }) => {
    await gotoStory(page, STORY('changes-while-open-in-dialog'));
    // The play function leaves the Dialog open.
    await expect(page.getByRole('dialog')).toBeVisible();
    const text = page.getByTestId('text');
    await page.getByTestId('before').focus();
    await page.keyboard.press('Tab');
    await expect(text).toBeFocused();
    await expect(tooltips(page)).toContainText('Supplier Bianchi');
    await page.keyboard.press('-');
    await expect(text).toHaveText('Short');
    await expect(tooltips(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(text).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('no leak', () => {
  test('tooltipContent and as never reach the DOM', async ({ page }) => {
    await gotoStory(page, STORY('rich-children'));
    const attrs = await page.getByTestId('custom').evaluate((el) => el.getAttributeNames());
    expect(attrs.filter((name) => /tooltip|^as$/i.test(name))).toEqual([]);
  });
});

// Touch: the `chromium-touch` project (tag `@touch`).
test.describe('touch @touch', () => {
  test('a tap on a truncated text leaves no tooltip open', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'width:120');
    const text = page.getByTestId('text');
    await text.tap();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    await text.tap();
    await page.waitForTimeout(300);
    await expect(tooltips(page)).toHaveCount(0);
  });
});

// The tooltip mounted at the first gesture (#1112): `Internal/TruncatedTextGestureFixture` has no play function, so the
// first hover or Tab of a test is the first gesture the texts receive.
const FIXTURE = (name: string) => `internal-truncatedtextgesturefixture--${name}`;
const TEXTS = [
  'Harbourline Traders - order 2026/0042 waiting for the warehouse',
  'Contoso Pharmaceuticals - invoice 2026/0173 approved by finance',
  'Fabrikam Logistics - delivery note 2026/0311 signed at the gate',
] as const;

/** Keeps the element of each test id on `window`, to compare the node found later with it (reference identity). */
const rememberNodes = (page: Page, ids: string[]) =>
  page.evaluate((list) => {
    const w = window as unknown as { __nodes: Record<string, Element | null> };
    w.__nodes = Object.fromEntries(list.map((id) => [id, document.querySelector(`[data-testid="${id}"]`)]));
  }, ids);
const sameNode = (page: Page, id: string) =>
  page.evaluate((testId) => {
    const w = window as unknown as { __nodes: Record<string, Element | null> };
    const now = document.querySelector(`[data-testid="${testId}"]`);
    return now !== null && now === w.__nodes[testId];
  }, id);
const centre = async (locator: Locator) => {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** The tooltip sits next to its text: just above it (the default side) and overlapping it horizontally. */
async function expectAnchoredTo(page: Page, text: Locator) {
  const t = (await text.boundingBox())!;
  const tip = (await tooltips(page).boundingBox())!;
  expect(tip.y + tip.height).toBeLessThanOrEqual(t.y + 1);
  expect(t.y - (tip.y + tip.height)).toBeLessThan(20);
  expect(tip.x).toBeLessThan(t.x + t.width);
  expect(tip.x + tip.width).toBeGreaterThan(t.x);
}

test.describe('tooltip mounted at the first gesture', () => {
  test('hover and focus keep the same element and box', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    await rememberNodes(page, ['text-0', 'text-1']);
    const hovered = page.getByTestId('text-0');
    const focused = page.getByTestId('text-1');
    const hoveredBox = await hovered.boundingBox();
    const focusedBox = await focused.boundingBox();

    await hovered.hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    expect(await sameNode(page, 'text-0')).toBe(true);
    expect(await hovered.boundingBox()).toEqual(hoveredBox);
    await expectAnchoredTo(page, hovered);

    await page.mouse.move(700, 5, { steps: 5 });
    await expect(tooltips(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'End' }).focus();
    await page.keyboard.press('Shift+Tab'); // the text that fits
    await page.keyboard.press('Shift+Tab'); // text-2
    await page.keyboard.press('Shift+Tab'); // text-1, untouched until now
    await expect(focused).toBeFocused();
    await expect(tooltips(page)).toHaveText(TEXTS[1]);
    expect(await sameNode(page, 'text-1')).toBe(true);
    expect(await focused.boundingBox()).toEqual(focusedBox);
    await expectAnchoredTo(page, focused);
  });

  test('the first hover after mount opens the tooltip', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    const text = page.getByTestId('text-2');
    const { x, y } = await centre(text);
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    // One single move: the event that mounts the tooltip is also the one that starts it.
    await page.mouse.move(x, y);
    await page.waitForTimeout(200);
    await expect(tooltips(page)).toHaveCount(0); // still within the usual delay
    await expect(tooltips(page)).toHaveText(TEXTS[2], { timeout: 3000 });
    await expectAnchoredTo(page, text);
  });

  test('the first Tab onto an untouched truncated text opens the tooltip; Escape closes it and keeps the focus', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    await page.getByRole('button', { name: 'Start' }).focus();
    await page.keyboard.press('Tab');
    const text = page.getByTestId('text-0');
    await expect(text).toBeFocused();
    await expect(tooltips(page)).toHaveText(TEXTS[0]);
    await page.keyboard.press('Escape');
    await expect(tooltips(page)).toHaveCount(0);
    await expect(text).toBeFocused();
    // The next text, also untouched, opens on its first Tab too; the text that fits does not.
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('text-1')).toBeFocused();
    await expect(tooltips(page)).toHaveText(TEXTS[1]);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('fits')).toBeFocused();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('a text that fits at mount and is truncated later opens on its first hover', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    const box = page.getByTestId('box-1');
    await box.evaluate((el) => ((el as HTMLElement).style.width = '1200px'));
    await page.getByTestId('text-1').hover();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    await page.mouse.move(700, 5, { steps: 5 });
    await box.evaluate((el) => ((el as HTMLElement).style.width = '160px'));
    await page.getByTestId('text-1').hover();
    await expect(tooltips(page)).toHaveText(TEXTS[1], { timeout: 3000 });
  });

  test('the full-text tooltip is hoverable, dismissable and persistent', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    const text = page.getByTestId('text-0');
    await text.hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    // Persistent: no timeout closes it while the pointer stays on the text.
    await page.waitForTimeout(2000);
    await expect(tooltips(page)).toHaveText(TEXTS[0]);
    // Hoverable: the pointer moves from the text onto the tooltip and stays there.
    const tip = await centre(tooltips(page));
    await page.mouse.move(tip.x, tip.y, { steps: 6 });
    await page.waitForTimeout(1500);
    await expect(tooltips(page)).toHaveText(TEXTS[0]);
    // Dismissable: Escape, with the pointer still on it.
    await page.keyboard.press('Escape');
    await expect(tooltips(page)).toHaveCount(0);

    // Opened by the keyboard: it stays while the focus stays, and Escape dismisses it.
    await page.mouse.move(700, 5, { steps: 5 });
    await page.getByRole('button', { name: 'Start' }).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(tooltips(page)).toHaveText(TEXTS[1]);
    await page.waitForTimeout(2000);
    await expect(tooltips(page)).toHaveText(TEXTS[1]);
    await page.keyboard.press('Escape');
    await expect(tooltips(page)).toHaveCount(0);
    await expect(page.getByTestId('text-1')).toBeFocused();
  });

  test('one hint at a time across truncated text, Tooltip and disabled reasons', async ({ page }) => {
    await gotoStory(page, FIXTURE('one-hint-at-a-time'));
    const text = page.getByTestId('text');
    await page.getByRole('button', { name: 'Archive' }).hover();
    await expect(tooltips(page)).toHaveText('Archive the order', { timeout: 3000 });
    await text.hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    await expect(tooltips(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'Approve' }).hover();
    await expect(tooltips(page)).toHaveText('Approval is pending', { timeout: 3000 });
    await expect(tooltips(page)).toHaveCount(1);
    await text.hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    await expect(tooltips(page)).toHaveCount(1);

    // The keyboard opens the next ones while the pointer rests on the first text: one at a time all along.
    await text.focus(); // a script focus opens nothing by itself
    for (const [expected, focusedId] of [
      ['Archive the order', null],
      ['Approval is pending', null],
      [TEXTS[1], 'second'],
    ] as const) {
      await page.keyboard.press('Tab');
      await expect(tooltips(page)).toHaveText(expected, { timeout: 3000 });
      await expect(tooltips(page)).toHaveCount(1);
      if (focusedId) await expect(page.getByTestId(focusedId)).toBeFocused();
    }
    await page.getByTestId('second').hover();
    await page.waitForTimeout(300);
    await expect(tooltips(page)).toHaveCount(1);
    await text.hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    await expect(tooltips(page)).toHaveCount(1);
  });

  test('name unchanged, described by the tooltip only while open', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    const text = page.getByTestId('text-0');
    // `aria-describedby` never names an element that is missing, and never the tooltip (the text is the element's
    // own content: a description would read it twice).
    const describedBy = () =>
      text.evaluate((el) => {
        const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
        return { ids, missing: ids.filter((id) => !document.getElementById(id)), tooltip: ids.filter((id) => document.getElementById(id)?.getAttribute('role') === 'tooltip') };
      });
    const before = await text.ariaSnapshot();
    expect(await describedBy()).toEqual({ ids: [], missing: [], tooltip: [] });

    await text.hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    expect(await text.ariaSnapshot()).toBe(before);
    expect(await describedBy()).toEqual({ ids: [], missing: [], tooltip: [] });

    await page.mouse.move(700, 5, { steps: 5 });
    await expect(tooltips(page)).toHaveCount(0);
    expect(await text.ariaSnapshot()).toBe(before);
    expect(await describedBy()).toEqual({ ids: [], missing: [], tooltip: [] });

    // The same by keyboard, and for a text inside a link: the link keeps its name.
    await page.getByRole('button', { name: 'Start' }).focus();
    await page.keyboard.press('Tab');
    await expect(tooltips(page)).toHaveText(TEXTS[0]);
    expect(await text.ariaSnapshot()).toBe(before);
    expect(await describedBy()).toEqual({ ids: [], missing: [], tooltip: [] });

    await gotoStory(page, FIXTURE('inside-interactive-elements'));
    const link = page.getByRole('link', { name: 'Orders of the northern warehouse and its suppliers' });
    await expect(link).toHaveCount(1);
    await link.hover();
    await expect(tooltips(page)).toHaveText('Orders of the northern warehouse and its suppliers', { timeout: 3000 });
    await expect(link).toHaveCount(1);
    await expect(link).not.toHaveAttribute('aria-describedby');
  });

  test('inside a breadcrumb link, the breadcrumb page and a status badge in a button: first hover opens, same node', async ({ page }) => {
    await gotoStory(page, FIXTURE('inside-interactive-elements'));
    const link = page.getByRole('link', { name: 'Orders of the northern warehouse and its suppliers' });
    const linkText = link.locator('span').first();
    await linkText.evaluate((el) => ((window as unknown as { __link: Element }).__link = el));
    const pageText = page.locator('[aria-current="page"]');
    const badgeText = page.getByTestId('badge-text');
    await rememberNodes(page, ['badge-text']);
    expect(await linkText.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

    await linkText.hover();
    await expect(tooltips(page)).toHaveText('Orders of the northern warehouse and its suppliers', { timeout: 3000 });
    expect(await linkText.evaluate((el) => el === (window as unknown as { __link: Element }).__link)).toBe(true);
    await expectAnchoredTo(page, linkText);

    await pageText.hover();
    await expect(tooltips(page)).toHaveText('Order 2026/0042 for Harbourline Traders, second delivery', { timeout: 3000 });

    await badgeText.hover();
    await expect(tooltips(page)).toHaveText('Waiting for approval from the purchasing department', { timeout: 3000 });
    expect(await sameNode(page, 'badge-text')).toBe(true);
    await expectAnchoredTo(page, badgeText);
    // The button around it still takes the click, which closes the tooltip.
    await page.getByTestId('badge-button').click();
    await expect(tooltips(page)).toHaveCount(0);
  });

  test('a text replaced while hovered shows the new text, and closes when the new one fits', async ({ page }) => {
    await gotoStory(page, FIXTURE('random'));
    const setText = (text: string) =>
      page.evaluate((t) => (window as unknown as { __truncatedFixture: { setText: (i: number, t: string) => void } }).__truncatedFixture.setText(0, t), text);
    await rememberNodes(page, ['text-0']);
    await page.getByTestId('text-0').hover();
    await expect(tooltips(page)).toHaveText(TEXTS[0], { timeout: 3000 });
    await setText('Litware Components - return 2026/0099 accepted at the counter');
    await expect(tooltips(page)).toHaveText('Litware Components - return 2026/0099 accepted at the counter');
    await setText('Short');
    await expect(tooltips(page)).toHaveCount(0);
    expect(await sameNode(page, 'text-0')).toBe(true);
  });

  test('a resize that leaves the open text fitting closes its tooltip; the focus stays', async ({ page }) => {
    await gotoStory(page, FIXTURE('random'));
    await page.getByRole('button', { name: 'Start' }).focus();
    await page.keyboard.press('Tab');
    await expect(tooltips(page)).toHaveText(TEXTS[0]);
    await page.getByTestId('box-0').evaluate((el) => ((el as HTMLElement).style.width = '1200px'));
    await expect(tooltips(page)).toHaveCount(0);
    await expect(page.getByTestId('text-0')).toBeFocused();
    // Narrowed again: nothing reopens by itself (no gesture), the next Tab onto it does.
    await page.getByTestId('box-0').evaluate((el) => ((el as HTMLElement).style.width = '160px'));
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(tooltips(page)).toHaveText(TEXTS[0]);
  });

  test('a text scrolled out of view while its tooltip is open: the tooltip closes', async ({ page }) => {
    await gotoStory(page, FIXTURE('random'));
    await page.getByTestId('text-1').hover();
    await expect(tooltips(page)).toHaveText(TEXTS[1], { timeout: 3000 });
    await page.getByTestId('scroller').evaluate((el) => (el.scrollTop = 600));
    await expect(tooltips(page)).toHaveCount(0);
  });
});

test.describe('touch: tooltip mounted at the first gesture @touch', () => {
  test('a tap opens nothing', async ({ page }) => {
    await gotoStory(page, FIXTURE('untouched'));
    const text = page.getByTestId('text-0');
    await text.tap();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
    await text.tap();
    await page.getByTestId('text-1').tap();
    await page.waitForTimeout(SETTLE);
    await expect(tooltips(page)).toHaveCount(0);
  });
});
