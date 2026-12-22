import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass } from '../helpers/story';
import { FORCED_COLORS_SUFFIX, visualEntries } from './visual-stories.mjs';

// One test per story tagged `visual` in Storybook's index.json, generated at load time:
// nothing is listed by hand and an untagged story is never photographed.
//
// Per-story options (as additional tags):
//   visual-viewport-only  capture only the viewport instead of the full scrollable page.
//   visual-focus          before the screenshot, press Shift and focus the one element marked `data-visual-focus`
//                         in the story, so `:focus-visible` matches and the keyboard focus indicator is photographed.
//   visual-forced-colors  an additional capture with `emulateMedia({ forcedColors: 'active' })`, saved as
//                         `<id>--forced-colors.png` (portals included, as in the normal capture).
// By default the screenshot is of the FULL PAGE (so tall components, e.g. an Object Page, are
// photographed below the fold too), not just #storybook-root, so portals (Dialog, Popover,
// Select...) rendered on document.body are part of the picture.

interface IndexEntry {
  id: string;
  type?: string;
  tags?: string[];
}

// The index is read from the built Storybook on disk (no server, no port, no network wait at
// load time): `playwright test --list`, UI mode and IDE integrations stay instantaneous. The
// webServer in playwright.config.ts builds `storybook-static/` before the tests are loaded.
const INDEX_PATH = fileURLToPath(new URL('../../storybook-static/index.json', import.meta.url));

function loadIndex(): Record<string, IndexEntry> {
  try {
    return (JSON.parse(readFileSync(INDEX_PATH, 'utf8')) as { entries?: Record<string, IndexEntry> }).entries ?? {};
  } catch (e) {
    throw new Error(
      `visual: cannot read ${INDEX_PATH} (${String(e)}). Run "npm run build-storybook" first.`,
    );
  }
}

// The filter lives in visual-stories.mjs, shared with scripts/visual-orphans.mjs (#517).
const visualStories: IndexEntry[] = visualEntries(loadIndex());

if (visualStories.length === 0) {
  throw new Error('visual: no story is tagged "visual" in index.json (the gate would pass vacuously)');
}

/**
 * A List Report of more than 30 rows mounts the others over the next frames (`progressiveRows`, on by default): a
 * capture waits until no table of the page has rows pending, so the picture is the complete table, as before.
 */
const rowsComplete = (page: Page) => expect(page.locator('[data-rop-rows-pending]')).toHaveCount(0);

for (const story of visualStories) {
  test(`visual: ${story.id}`, async ({ page }, testInfo) => {
    // Baselines are only valid if produced inside the pinned Docker image (scripts/visual-docker.mjs
    // sets VISUAL_DOCKER=1). Refuse to write any from the host browser, however it was invoked.
    if (testInfo.config.updateSnapshots !== 'none' && !process.env.VISUAL_DOCKER) {
      throw new Error(
        'visual: refusing to update baselines outside the pinned Docker image (VISUAL_DOCKER is not set). ' +
          'Run "npm run test:visual:update" instead; nothing was written.',
      );
    }
    // Waits for the story's play function: a story whose picture needs an interaction (a tooltip
    // opened by a simulated hover) is photographed after it, not while it is still running. It
    // also throws on render errors, so we never photograph Storybook's error page.
    if (story.type === 'docs') {
      // A Docs/MDX page (the Introduction): no play function; open the docs view and wait for the live
      // demos to be on the page before photographing it.
      await page.goto(`/iframe.html?id=${story.id}&viewMode=docs`);
      await page.waitForSelector('[data-testid="demo-frame-list-report"] table');
      await page.waitForSelector('[data-testid="demo-frame-field-states"] input');
      // The code blocks are highlighted lazily: until then they are empty (height 0), and the page grows by
      // several hundred px when the highlighter arrives. Photograph only once every block is highlighted.
      await page.waitForFunction(() => {
        const blocks = document.querySelectorAll('.sbdocs-content pre');
        return blocks.length > 0 && [...blocks].every((pre) => pre.querySelector('.token') !== null);
      });
      // The first full-page capture changes the layout of the page for good (the table columns of the Free and
      // Pro table end up a few px different, one row wraps: the page goes from 5458 to 5483 px, because the
      // faces of the font are dropped and reloaded by the capture). Take that capture here, unchecked, so the
      // checked one starts from the layout that every following capture reproduces; otherwise Playwright's
      // "two consecutive stable screenshots" compares the layout before and after it and never settles.
      await rowsComplete(page);
      await page.screenshot({ fullPage: true });
      await page.evaluate(() => Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined))));
    } else {
      await expectPlayToPass(page, story.id);
    }
    // Forced colors overrides caret-color, so a focused text field shows its caret there: `caret-animation: manual`
    // stops its blink, or the stable capture would hold either phase (#1032).
    await page.addStyleTag({
      content: `*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; caret-animation: manual !important; }`,
    });
    if (story.tags?.includes('visual-focus')) await focusMarkedElement(page, story.id);
    await page.evaluate(() => document.fonts.ready);
    await rowsComplete(page);
    const options = {
      fullPage: !story.tags?.includes('visual-viewport-only'),
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    } as const;
    await expect(page).toHaveScreenshot(`${story.id}.png`, options);
    if (story.tags?.includes('visual-forced-colors')) {
      await page.emulateMedia({ forcedColors: 'active' });
      await expect(page).toHaveScreenshot(`${story.id}${FORCED_COLORS_SUFFIX}.png`, options);
      await page.emulateMedia({ forcedColors: 'none' });
    }
  });
}

/**
 * `visual-focus`: a key press first (so the browser treats the focus as keyboard driven), then focus the single
 * element marked `data-visual-focus`, and check that `:focus-visible` matches. No marked element, several, or a focus
 * that is not visible fail the test: the picture would not show what the tag promises.
 */
async function focusMarkedElement(page: Page, id: string): Promise<void> {
  const marked = page.locator('[data-visual-focus]');
  const count = await marked.count();
  if (count !== 1) {
    throw new Error(`visual: "${id}" is tagged visual-focus, so it needs exactly one element marked data-visual-focus (found ${count})`);
  }
  await page.keyboard.press('Shift');
  await marked.focus();
  if (!(await marked.evaluate((el) => el.matches(':focus-visible')))) {
    throw new Error(`visual: "${id}": the element marked data-visual-focus is not :focus-visible after a keyboard focus`);
  }
}
