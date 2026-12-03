import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

const SIZES = { xs: 12, sm: 16, md: 20, lg: 24, xl: 32 } as const;

test.describe('Primitives/Spinner', () => {
  test('the Playground play function passes and axe is clean', async ({ page }) => {
    await expectPlayToPass(page, 'primitives-spinner--playground');
    await expectNoA11yViolations(page);
  });

  test('every story is free of a11y violations', async ({ page }) => {
    for (const id of ['sizes', 'inline-with-text', 'on-primary']) {
      await gotoStory(page, `primitives-spinner--${id}`);
      await expectNoA11yViolations(page);
    }
  });

  test('each size matches its --icon-rop-* token within 0.5px', async ({ page }) => {
    await gotoStory(page, 'primitives-spinner--sizes');
    for (const [size, px] of Object.entries(SIZES)) {
      const box = (await page.getByTestId(`spinner-${size}`).boundingBox())!;
      expect(Math.abs(box.width - px)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.height - px)).toBeLessThanOrEqual(0.5);
    }
  });

  test('the colour is inherited (currentColor): white inside a primary background', async ({ page }) => {
    await gotoStory(page, 'primitives-spinner--on-primary');
    const colours = await page.getByTestId('on-primary').evaluate((el) => ({
      own: getComputedStyle(el).color,
      parent: getComputedStyle(el.parentElement!).color,
      stroke: getComputedStyle(el.querySelector('path')!).stroke,
    }));
    expect(colours.own).toBe(colours.parent);
    expect(colours.stroke).toBe(colours.parent);
    expect(colours.own).toBe('rgb(255, 255, 255)');
  });

  test('announces: the region exists empty, then the SAME node gains "Loading" once', async ({ page }) => {
    // The play function runs one full cycle on load: wait for it, then observe a second one.
    await expectPlayToPass(page, 'primitives-spinner--playground');
    await expect(page.getByRole('status')).toHaveCount(0);
    // Observe the DOM from before the click: record every text mutation of any status region.
    await page.evaluate(() => {
      const w = window as unknown as { __log: string[] };
      w.__log = [];
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of Array.from(r.addedNodes)) {
            const el = n instanceof Element ? n : null;
            if (el?.matches('[role="status"]')) w.__log.push(`region-added:"${el.textContent}"`);
          }
          const target = r.target instanceof Element ? r.target : r.target.parentElement;
          if (target?.closest('[role="status"]') && r.type !== 'childList') w.__log.push('text');
          if (target?.closest('[role="status"]') && r.type === 'childList' && r.addedNodes.length > 0 && !target.matches('[role="status"]'))
            w.__log.push(`text:"${target.textContent}"`);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await page.getByRole('button', { name: 'Refresh' }).click();
    const status = page.getByRole('status');
    await expect(status).toHaveText('Loading');
    await expect(status).toHaveCount(0, { timeout: 5000 });
    const log = await page.evaluate(() => (window as unknown as { __log: string[] }).__log);
    // The region was inserted empty, then its text was written once.
    expect(log[0]).toBe('region-added:""');
    expect(log.filter((l) => l.startsWith('text:"Loading"'))).toHaveLength(1);
  });

  test('rotates normally; with prefers-reduced-motion there is no animation and the shape stays visible', async ({
    page,
  }) => {
    await gotoStory(page, 'primitives-spinner--sizes');
    const running = await page.getByTestId('spinner-md').evaluate((el) => el.querySelector('svg')!.getAnimations().length);
    expect(running).toBeGreaterThan(0);
    const duration = await page
      .getByTestId('spinner-md')
      .evaluate((el) => getComputedStyle(el.querySelector('svg')!).animationDuration);
    expect(duration).toBe('0.8s');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoStory(page, 'primitives-spinner--sizes');
    const reduced = await page.getByTestId('spinner-md').evaluate((el) => {
      const svg = el.querySelector('svg')!;
      const arc = el.querySelector('path')!.getBoundingClientRect();
      return {
        animations: svg.getAnimations().length + el.getAnimations({ subtree: true }).length,
        arcWidth: arc.width,
        arcHeight: arc.height,
        stroke: getComputedStyle(el.querySelector('path')!).stroke,
      };
    });
    expect(reduced.animations).toBe(0);
    expect(reduced.arcWidth).toBeGreaterThan(0);
    expect(reduced.arcHeight).toBeGreaterThan(0);
    expect(reduced.stroke).not.toBe('none');
  });

  test('reduced motion also applies in the announced Playground (no animation, region still announces)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectPlayToPass(page, 'primitives-spinner--playground');
    await page.getByRole('button', { name: 'Refresh' }).click();
    const status = page.getByRole('status');
    await expect(status).toHaveText('Loading');
    expect(await status.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  });

  test('inline with body text: the box is vertically aligned with the text within 1px and does not grow the line', async ({
    page,
  }) => {
    await gotoStory(page, 'primitives-spinner--inline-with-text');
    const m = await page.evaluate(() => {
      const line = document.querySelector('[data-testid="line"]')!;
      const sp = document.querySelector('[data-testid="inline-spinner"]')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(line.firstChild!);
      const text = range.getBoundingClientRect();
      return {
        spinnerCentre: sp.top + sp.height / 2,
        textCentre: text.top + text.height / 2,
        lineHeight: line.getBoundingClientRect().height,
        lineHeightCss: parseFloat(getComputedStyle(line).lineHeight),
      };
    });
    expect(Math.abs(m.spinnerCentre - m.textCentre)).toBeLessThanOrEqual(1);
    // A 16px box inside a body line: the line keeps its own height.
    expect(Math.abs(m.lineHeight - m.lineHeightCss)).toBeLessThanOrEqual(1);
  });

  // Outside a line of text (flex, grid, absolute, block) the spinner is centred on its own box, like
  // the icons: the cap-height rule is a `vertical-align` length, which only acts inside a line box.
  test('Sizes (flex, no text): the drawn ring is centred on its box and the box on the row, within 0.5px', async ({ page }) => {
    await gotoStory(page, 'primitives-spinner--sizes');
    for (const size of Object.keys(SIZES)) {
      const m = await page.getByTestId(`spinner-${size}`).evaluate((el) => {
        const root = el.getBoundingClientRect();
        const svg = el.querySelector('svg')!.getBoundingClientRect();
        const row = el.parentElement!.getBoundingClientRect();
        return { root: root.top + root.height / 2, svg: svg.top + svg.height / 2, row: row.top + row.height / 2 };
      });
      expect(Math.abs(m.svg - m.root), `${size} svg vs root: ${JSON.stringify(m)}`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(m.root - m.row), `${size} root vs row: ${JSON.stringify(m)}`).toBeLessThanOrEqual(0.5);
    }
  });

  test('absolutely centred overlay: the ring is on the centre of its host at every size, within 0.5px', async ({ page }) => {
    await gotoStory(page, 'internal-spinnerfixtures--outside-text');
    for (const size of Object.keys(SIZES)) {
      const m = await page.getByTestId(`overlay-spinner-${size}`).evaluate((el) => {
        const svg = el.querySelector('svg')!.getBoundingClientRect();
        const host = el.parentElement!.getBoundingClientRect();
        return { svg: svg.top + svg.height / 2, host: host.top + host.height / 2 };
      });
      expect(Math.abs(m.svg - m.host), `${size}: ${JSON.stringify(m)}`).toBeLessThanOrEqual(0.5);
    }
  });

  // A custom size (`--rop-spinner-size`, here through `style`) outside a line of text: the box takes
  // the custom side and the ring stays on its centre, as at the token sizes. The `size-10` case pins
  // the documented behaviour of a size utility: the box follows it, and outside text it is centred too.
  test('custom size outside text (absolute overlay, flex row): the box has the custom side and the ring is centred on it, within 0.5px', async ({
    page,
  }) => {
    await gotoStory(page, 'internal-spinnerfixtures--outside-text');
    const cases = [
      ['overlay-spinner-custom', 40],
      ['flex-spinner-custom', 40],
      ['flex-spinner-size-utility', 40],
    ] as const;
    for (const [id, px] of cases) {
      const m = await page.getByTestId(id).evaluate((el) => {
        const root = el.getBoundingClientRect();
        const svg = el.querySelector('svg')!.getBoundingClientRect();
        const host = el.parentElement!.getBoundingClientRect();
        return {
          width: root.width,
          height: root.height,
          root: root.top + root.height / 2,
          svg: svg.top + svg.height / 2,
          host: host.top + host.height / 2,
        };
      });
      const detail = `${id}: ${JSON.stringify(m)}`;
      expect(Math.abs(m.width - px), detail).toBeLessThanOrEqual(0.5);
      expect(Math.abs(m.height - px), detail).toBeLessThanOrEqual(0.5);
      expect(Math.abs(m.svg - m.root), detail).toBeLessThanOrEqual(0.5);
      expect(Math.abs(m.root - m.host), detail).toBeLessThanOrEqual(0.5);
    }
  });

  test('on a coloured flex row with text (OnPrimary): the ring is on the centre of the row, within 0.5px', async ({ page }) => {
    await gotoStory(page, 'primitives-spinner--on-primary');
    const m = await page.getByTestId('on-primary').evaluate((el) => {
      const svg = el.querySelector('svg')!.getBoundingClientRect();
      const root = el.getBoundingClientRect();
      const row = el.parentElement!;
      const cs = getComputedStyle(row);
      const r = row.getBoundingClientRect();
      const inner = r.top + parseFloat(cs.paddingTop) + (r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / 2;
      return { svg: svg.top + svg.height / 2, root: root.top + root.height / 2, row: inner };
    });
    expect(Math.abs(m.svg - m.row), JSON.stringify(m)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(m.svg - m.root), JSON.stringify(m)).toBeLessThanOrEqual(0.5);
  });

  test('a narrow overflow:hidden container does not clip the ring', async ({ page }) => {
    await gotoStory(page, 'internal-spinnerfixtures--outside-text');
    const m = await page.getByTestId('clip-spinner').evaluate((el) => {
      // The root box: the ring is drawn inside it (the rotated bounding box of the svg is larger than the ring).
      const box = el.getBoundingClientRect();
      const clip = el.parentElement!.getBoundingClientRect();
      return { svgTop: box.top, svgBottom: box.bottom, clipTop: clip.top, clipBottom: clip.bottom, ringOffset: (() => { const r = el.querySelector('svg')!.getBoundingClientRect(); return r.top + r.height / 2 - (box.top + box.height / 2); })() };
    });
    // The ring is centred on its own box (a rotation keeps the centre): nothing pushes it out of the clip.
    expect(Math.abs(m.ringOffset), JSON.stringify(m)).toBeLessThanOrEqual(0.01);
    expect(m.svgTop, JSON.stringify(m)).toBeGreaterThanOrEqual(m.clipTop - 0.01);
    expect(m.svgBottom, JSON.stringify(m)).toBeLessThanOrEqual(m.clipBottom + 0.01);
  });

  test('a consumer `align-top` wins over the default cap alignment (computed vertical-align)', async ({ page }) => {
    await gotoStory(page, 'internal-spinnerfixtures--outside-text');
    const align = await page.getByTestId('consumer-align-spinner').evaluate((el) => getComputedStyle(el).verticalAlign);
    expect(align).toBe('top');
    // And the default, in the same page, is a length (the cap rule), not a keyword.
    await gotoStory(page, 'primitives-spinner--inline-with-text');
    const dflt = await page.getByTestId('inline-spinner').evaluate((el) => getComputedStyle(el).verticalAlign);
    expect(dflt).toMatch(/^-?[\d.]+px$/);
  });
});
