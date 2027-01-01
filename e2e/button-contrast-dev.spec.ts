import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { settleMotion } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// The development warning about the content colour of a transparent or icon-only Button (#1039), on toggles (#1116), in a
// real browser: what it reads depends on the transition of the plate and on `:active`, which jsdom does not have. The
// Storybook of the e2e tests is a production build, without the warning: its page gives the styles, and the buttons come
// from a development bundle of the source.

const SRC = fileURLToPath(new URL('../packages/core/src', import.meta.url));
const PAGE = `
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from './button/Button';
const icon = <svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z" /></svg>;
function Toggle({ id, start = false, ...props }) {
  const [on, setOn] = useState(start);
  useEffect(() => {
    const flip = (event) => event.detail === id && setOn((value) => !value);
    window.addEventListener('flip', flip);
    return () => window.removeEventListener('flip', flip);
  }, [id]);
  return <Button data-testid={id} pressed={on} onClick={() => setOn(!on)} {...props} />;
}
createRoot(document.body.appendChild(document.createElement('div'))).render(
  <div style={{ display: 'flex', gap: 16, padding: 40, background: 'var(--color-rop-surface)' }}>
    <Toggle id="ghost" variant="ghost">Ghost</Toggle>
    <Toggle id="icon" size="icon-md" aria-label="Icon">{icon}</Toggle>
    <Toggle id="secondary">Secondary</Toggle>
    <Toggle id="inline" size="inline">Inline</Toggle>
    <Toggle id="own" start size="icon-md" aria-label="Own" className="own-background">{icon}</Toggle>
  </div>,
);`;

let bundle = '';
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: PAGE, resolveDir: SRC, loader: 'tsx' },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"development"' },
    // The tokens, which `cn` reads as text.
    loader: { '.css': 'text' },
    write: false,
    logLevel: 'silent',
  });
  bundle = result.outputFiles[0]!.text;
});

/** Opens the page and returns the contrast warnings it has logged so far, a live list. */
async function openDev(page: Page): Promise<string[]> {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('its content colour')) warnings.push(message.text());
  });
  await gotoStory(page, 'internal-buttonpressedfixtures--activation');
  // In the layer of the utilities, so the plate still wins over it while the toggle is on.
  await page.addStyleTag({ content: '@layer rop.utilities { .own-background { background-color: #5b738b; } }' });
  await page.addScriptTag({ content: bundle });
  await expect(page.getByTestId('own')).toBeVisible();
  return warnings;
}

/** The state is drawn, every transition has ended, and the check has had a frame to read the result. */
async function settled(page: Page): Promise<void> {
  const frame = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await frame();
  await settleMotion(page);
  await frame();
}

const flip = (page: Page, id: string) => page.evaluate((detail) => void window.dispatchEvent(new CustomEvent('flip', { detail })), id);
const WAYS: Record<string, (page: Page, id: string) => Promise<void>> = {
  Space: async (page, id) => {
    await page.getByTestId(id).focus();
    await page.keyboard.press('Space');
  },
  Enter: async (page, id) => {
    await page.getByTestId(id).focus();
    await page.keyboard.press('Enter');
  },
  'a click': (page, id) => page.getByTestId(id).click(),
  'a slow click': async (page, id) => {
    await page.getByTestId(id).hover();
    await page.mouse.down();
    await settled(page);
    await page.mouse.up();
  },
  'its owner': flip,
  'its owner, held down': async (page, id) => {
    await page.getByTestId(id).hover();
    await page.mouse.down();
    await settled(page);
    await flip(page, id);
    await settled(page);
    // Released elsewhere: no click.
    await page.mouse.move(0, 0);
    await page.mouse.up();
  },
};

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`contrast warning of a toggle, reduced motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });
    for (const [way, turn] of Object.entries(WAYS)) {
      test(`turned on and off by ${way}: none with the colours of the library, one for a colour that fails only when off @engines`, async ({ page }) => {
        const warnings = await openDev(page);
        for (const id of ['ghost', 'icon', 'secondary', 'inline']) {
          for (const pressed of ['true', 'false']) {
            await turn(page, id);
            await settled(page);
            await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', pressed);
            expect.soft(warnings.splice(0), `${id}, pressed ${pressed}`).toEqual([]);
          }
        }
        const own = page.getByTestId('own');
        // While it is on, the plate covers the background that is too dark for the content.
        expect(await own.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgb(91, 115, 139)');
        await turn(page, 'own');
        await settled(page);
        await expect(own).toHaveAttribute('aria-pressed', 'false');
        // Under the pointer it has another background.
        await page.mouse.move(0, 0);
        await expect.poll(() => warnings).toEqual([expect.stringMatching(/"Own": its content colour #\w+ on the background #5b738b/)]);
      });
    }
  });
}
