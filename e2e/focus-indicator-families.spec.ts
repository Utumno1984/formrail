import { expect, test, type Page } from '@playwright/test';
import { colourOf, pixelsAt } from './helpers/colour';
import { keyboardFocus } from './helpers/field-focus';
import { expectFocusRingInside } from './helpers/geometry';
import { gotoStory } from './helpers/story';

// The families of cases `expectFocusRingInside` must see (#864), one test per member, each mounted in the canvas of an
// existing fixture story (so the real tokens are loaded), replacing its markup; nothing is added to the published
// stories:
// - F1, what focusing makes appear, disappear or move: display, visibility, content, size, absolute or fixed
//   position, the parent, an element elsewhere in the page;
// - F2, what draws without being the ring: an outline, an inset, outer, blurred, transparent or multiple box-shadow, a
//   border, a pseudo-element, a background, a transparent colour in rgba, oklch or `transparent`, a dotted line;
// - F3, what covers or cuts the ring: a sibling, a child, a sticky cell, an overlay, overflow, clip-path, contain, mask,
//   transform.

const CSS = `
  .f-row { display: flex; align-items: center; gap: 12px; padding: 16px; background: #ffffff; font: 14px/20px sans-serif; color: #1d2d3e; }
  .f-col { display: grid; gap: 12px; justify-items: start; padding: 16px; background: #ffffff; font: 14px/20px sans-serif; color: #1d2d3e; }
  .f-col p { margin: 0; }
  .f-btn {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
    height: 36px; padding: 0 12px; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
    color: #1d2d3e; font: 14px/1 sans-serif; white-space: nowrap;
  }
  .f-in:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
`;

/** Replaces the canvas of a fixture story with `html` (plus the shared CSS and `css`) and returns the `target` locator. */
async function mount(page: Page, html: string, css = '') {
  await gotoStory(page, 'internal-geometryfixtures--focus-inside-healthy');
  await page.evaluate(
    ({ style, markup }) => {
      const root = document.querySelector('#storybook-root')!;
      root.innerHTML = `<style>${style}</style>${markup}`;
    },
    { style: CSS + css, markup: html },
  );
  return page.getByTestId('target');
}

const button = (extra = '', style = '') =>
  `<button type="button" class="f-btn f-in ${extra}" data-testid="target"${style ? ` style="${style}"` : ''}>Focus me</button>`;

test.describe('F1: what focusing makes appear, disappear or move', () => {
  test('fails: a hint shown on focus as the next sibling (display: none -> block) appears in the flow', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-col">${button('f-trigger')}<p class="f-hint">Press Enter to edit</p><p>The paragraph below</p></div>`,
      '.f-hint { display: none; height: 40px; } .f-trigger:focus-visible + .f-hint { display: block; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /^expectFocusRingInside: focusing made <p> "Press Enter to edit" appear in the flow \(it was not rendered without focus\)/,
    );
  });

  test('fails: a sibling hidden on focus (display: block -> none) disappears from the flow', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-col">${button('f-trigger')}<p class="f-help">Help text</p><p>The paragraph below</p></div>`,
      '.f-trigger:focus-visible + .f-help { display: none; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing made <p> "Help text" disappear from the flow \(it was rendered without focus\)/);
  });

  test('fails: an element added to the DOM on focus, and one removed from it', async ({ page }) => {
    const target = await mount(page, `<div class="f-col" data-testid="col">${button()}<p>The paragraph below</p></div>`);
    await target.evaluate((el) =>
      el.addEventListener('focus', () => {
        const p = document.createElement('p');
        p.textContent = 'Added on focus';
        el.after(p);
      }),
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing made <p> "Added on focus" appear in the flow/);

    const again = await mount(page, `<div class="f-col">${button()}<p class="f-gone">Removed on focus</p><p>The paragraph below</p></div>`);
    await again.evaluate((el) => el.addEventListener('focus', () => document.querySelector('.f-gone')!.remove()));
    await expect(expectFocusRingInside(again)).rejects.toThrow(/focusing made <p> "Removed on focus" disappear from the flow/);
  });

  test('passes: a sibling that only becomes visible (visibility: hidden -> visible) keeps its room', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-col">${button('f-trigger')}<p class="f-hint">Press Enter to edit</p><p>The paragraph below</p></div>`,
      '.f-hint { visibility: hidden; } .f-trigger:focus-visible + .f-hint { visibility: visible; }',
    );
    await expectFocusRingInside(target);
  });

  test('fails: a sibling whose text changes on focus grows and moves what follows', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button()}<span class="f-status">Saved</span><span>Next</span></div>`);
    await target.evaluate((el) => el.addEventListener('focus', () => (document.querySelector('.f-status')!.textContent = 'Saved just now, press Enter')));
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing moved <span> "Saved just now, press En…" by \d+\.\dpx/);
  });

  test('fails: a sibling whose ::after content appears on focus grows', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row">${button('f-trigger')}<span class="f-badge">Badge</span><span>Next</span></div>`,
      ".f-trigger:focus-visible + .f-badge::after { content: ' (focused)'; }",
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing moved <span> "Badge" by \d+\.\dpx/);
  });

  test('fails: a parent that grows its padding on focus-within moves the target', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-col"><div class="f-pad">${button()}</div><p>The paragraph below</p></div>`,
      '.f-pad { padding: 4px; } .f-pad:focus-within { padding: 8px; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing moved <button data-testid="target"> "Focus me" by 4\.0px/);
  });

  test('fails: a hint shown on focus in another branch of the page (a cousin of the target) appears in the flow', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-col"><div class="f-field"><div class="f-control">${button()}</div><div class="f-messages"><p class="f-hint">Use letters only</p></div></div><p>The paragraph below</p></div>`,
      '.f-hint { display: none; } .f-field:focus-within .f-hint { display: block; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing made <p> "Use letters only" appear in the flow/);
  });

  test('fails: a sibling that leaves the flow on focus (position: static -> absolute)', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row" style="position: relative">${button('f-trigger')}<span class="f-leave">Leaves</span><span>Next</span></div>`,
      '.f-trigger:focus-visible + .f-leave { position: absolute; top: 0; left: 320px; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/focusing took <span> "Leaves" out of the flow \(absolutely or fixed positioned on focus\)/);
  });

  test('passes: an absolutely positioned hint that appears, an absolute sibling that moves, a fixed element that appears', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><div style="position: relative; display: inline-flex">${button('f-trigger')}<span class="f-tip">Tip</span><span class="f-mover">Mover</span></div>
       <span class="f-fixed">Fixed</span></div>`,
      `.f-tip { position: absolute; top: 100%; left: 0; margin-top: 8px; display: none; }
       .f-trigger:focus-visible ~ .f-tip { display: block; }
       .f-mover { position: absolute; left: 200px; top: 0; }
       .f-trigger:focus-visible ~ .f-mover { left: 260px; top: 4px; }
       .f-fixed { position: fixed; right: 0; bottom: 0; display: none; }
       .f-row:has(.f-trigger:focus-visible) .f-fixed { display: block; }`,
    );
    await expectFocusRingInside(target);
  });

  test('passes: an absolutely positioned tip that closes on focus, with its text in flow inside it', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><div style="position: relative; display: inline-flex">${button('f-trigger')}<div class="f-tip"><p>Saved</p></div></div></div>`,
      '.f-tip { position: absolute; top: 100%; left: 0; margin-top: 8px; } .f-tip p { margin: 0; } .f-trigger:focus-visible + .f-tip { display: none; }',
    );
    await expectFocusRingInside(target);
  });
});

test.describe('F2: what draws without being the ring', () => {
  test('fails: a permanent 2px inset selection plus a 1px outline on focus is a 1px ring', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row">${button('f-selected', 'width: 120px')}</div>`,
      `.f-selected { box-shadow: inset 0 0 0 2px var(--color-rop-focus); }
       .f-btn.f-selected:focus-visible { outline: 1px solid var(--color-rop-focus); outline-offset: -4px; }`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the focus line of the owner <button data-testid="target"> "Focus me" is 1\.0px wide \(a solid outline of 1px\)/);
  });

  test('a 1px outline plus a 2px inset box-shadow: passes when the shadow is added on focus, fails when it is always there', async ({ page }) => {
    await gotoStory(page, 'internal-geometryfixtures--focus-inside-thin-ring');
    const thin = page.getByTestId('target');
    // (`.fi-btn.fi-thin`: the fixture's own style element, later in the document, resets `.fi-btn` with `all: unset`.)
    const permanent = await page.addStyleTag({ content: '.fi-btn.fi-thin { box-shadow: inset 0 0 0 2px var(--color-rop-focus); }' });
    await expect(expectFocusRingInside(thin)).rejects.toThrow(
      /the owner <button data-testid="target"> "Focus me" draws no focus indicator: the lines it draws on focus are already there without focus/,
    );
    await permanent.evaluate((node) => (node as Element).remove());
    await page.addStyleTag({ content: '.fi-thin:focus-visible { box-shadow: inset 0 0 0 2px var(--color-rop-focus); }' });
    await expectFocusRingInside(thin);
  });

  test('passes: an owner with an elevation (a blurred outer shadow) and a -2px ring on focus', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button('', 'box-shadow: 0 4px 16px rgb(0 0 0 / 0.2)')}</div>`);
    await expectFocusRingInside(target);
    // A hairline elevation (0 1px 2px) is not a line either.
    await target.evaluate((el) => ((el as HTMLElement).style.boxShadow = '0 1px 2px rgb(0 0 0 / 0.3)'));
    await expectFocusRingInside(target);
  });

  test('passes: the real Toast (elevation 0 4px 16px) with its ring inside; fails with the ring moved outside, not on its elevation', async ({ page }) => {
    await gotoStory(page, 'overlays-toast--tones');
    const toast = page.locator('[data-state="open"]').first();
    await expectFocusRingInside(toast);
    await page.addStyleTag({ content: '[data-state="open"]:focus-visible { outline-offset: 2px !important; }' });
    await expect(expectFocusRingInside(toast)).rejects.toThrow(/^expectFocusRingInside: the ring lies 4\.0px outside the border box/);
  });

  test('fails: a glow (a blurred box-shadow) as the only focus style', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button('f-glow')}</div>`, '.f-btn.f-glow:focus-visible { outline: none; box-shadow: 0 0 6px 2px var(--color-rop-focus); }');
    await expect(expectFocusRingInside(target)).rejects.toThrow(/draws no focus line: only a blurred box-shadow \(a glow\) appears on focus, and a blur is not a line/);
  });

  for (const [name, rule] of [
    ['a transparent box-shadow', 'outline: none; box-shadow: inset 0 0 0 2px transparent;'],
    ['an rgba box-shadow with alpha 0', 'outline: none; box-shadow: 0 0 0 2px rgba(10, 110, 209, 0);'],
    ['a transparent outline', 'outline: 2px solid transparent;'],
    ['an rgba outline with alpha 0', 'outline: 2px solid rgba(10, 110, 209, 0);'],
    ['an oklch outline with alpha 0', 'outline: 2px solid oklch(0.55 0.15 250 / 0);'],
    ['an oklab outline with alpha 0', 'outline: 2px solid oklab(0.55 -0.05 -0.14 / 0);'],
    ['a lab outline with alpha 0', 'outline: 2px solid lab(45 -5 -50 / 0);'],
  ] as const) {
    test(`fails: ${name} draws nothing`, async ({ page }) => {
      const target = await mount(page, `<div class="f-row">${button('f-clear')}</div>`, `.f-btn.f-clear:focus-visible { ${rule} }`);
      await expect(expectFocusRingInside(target)).rejects.toThrow(/draws no focus indicator \(no visible outline or box-shadow/);
    });
  }

  test('passes: an oklch outline that is opaque is a ring', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button('f-ok')}</div>`, '.f-btn.f-ok:focus-visible { outline-color: oklch(0.55 0.15 250 / 1); }');
    await expectFocusRingInside(target);
  });

  for (const style of ['dotted', 'dashed']) {
    test(`fails: a ${style} outline is not a solid line`, async ({ page }) => {
      const target = await mount(page, `<div class="f-row">${button('f-dots')}</div>`, `.f-btn.f-dots:focus-visible { outline-style: ${style}; }`);
      await expect(expectFocusRingInside(target)).rejects.toThrow(
        new RegExp(`the focus line of the owner .* is not a solid line \\(a ${style} outline of 2px\\); design principle 6 asks for a solid 2px line`),
      );
    });
  }

  test('fails: a ::after ring that is display: none draws nothing', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row">${button('f-ghost', 'position: relative')}</div>`,
      `.f-ghost::after { content: ''; display: none; position: absolute; inset: 0; }
       .f-btn.f-ghost:focus-visible { outline: none; }
       .f-ghost:focus-visible::after { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/draws no focus indicator \(no visible outline or box-shadow/);
  });

  test('fails: a ::after ring in flow (not absolutely positioned) is named, never guessed', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row">${button('f-inflow', 'position: relative')}</div>`,
      `.f-inflow::after { content: ''; display: inline-block; width: 10px; height: 10px; margin-left: 6px; }
       .f-btn.f-inflow:focus-visible { outline: none; }
       .f-inflow:focus-visible::after { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /cannot measure the ring drawn by the ::after of the owner .*: it has position: static; only an absolutely positioned pseudo-element can be measured/,
    );
  });

  test('fails: a ::before frame that is always there plus a 1px outline on focus is a 1px ring', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row">${button('f-frame', 'position: relative; width: 120px')}</div>`,
      `.f-frame::before { content: ''; position: absolute; inset: 0; border: 2px solid var(--color-rop-focus); border-radius: 7px; }
       .f-btn.f-frame:focus-visible { outline: 1px solid var(--color-rop-focus); outline-offset: -4px; }`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/is 1\.0px wide \(a solid outline of 1px\)/);
  });

  test('fails: a border colour change alone is not a ring', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button('f-border')}</div>`, '.f-btn.f-border:focus-visible { outline: none; border-color: var(--color-rop-focus); }');
    await expect(expectFocusRingInside(target)).rejects.toThrow(/draws no focus indicator: only its background or border colour changes on focus/);
  });

  test('passes: an outset ring drawn by two box-shadows of one colour (1px and 2px) is a 2px line', async ({ page }) => {
    for (const shadows of ['0 0 0 1px var(--color-rop-focus), 0 0 0 2px var(--color-rop-focus)', '0 0 0 2px var(--color-rop-focus), 0 0 0 1px var(--color-rop-focus)']) {
      const target = await mount(page, `<div class="f-row">${button('f-two')}</div>`, `.f-btn.f-two:focus-visible { outline: none; box-shadow: ${shadows}; }`);
      await expectFocusRingInside(target, { allowOutset: 2 });
    }
  });

  test('passes: a neighbour with a transparent 2px border (and no background) touching the ring is no line', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row" style="gap: 0">${button()}<div class="f-ghost-border"></div></div>`,
      '.f-ghost-border { box-sizing: border-box; width: 36px; height: 36px; border: 2px solid transparent; }',
    );
    await expectFocusRingInside(target);
    // The same border in a colour is a line.
    await page.addStyleTag({ content: '.f-ghost-border { border-color: #7b8fa5 !important; }' });
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring 0\.0px from the \w+ border line of the <div> \(on its right\)/);
  });
});

test.describe('F3: what covers or cuts the ring', () => {
  test('fails: an absolutely positioned sibling in the colour of the backdrop covers half the control', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><div style="position: relative; display: inline-flex">${button('', 'width: 120px')}<span class="f-cover"></span></div></div>`,
      '.f-cover { position: absolute; left: 0; top: -1px; bottom: -1px; width: 60px; background: #ffffff; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at \(\d+, -?\d+\) from the owner's top-left corner, on its top side by <span>$/);
    // With pointer-events: none it covers just the same.
    await page.addStyleTag({ content: '.f-cover { pointer-events: none; }' });
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by <span>$/);
  });

  test('passes: a transparent absolutely positioned element over the control (a stretched hit area) covers nothing', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><div style="position: relative; display: inline-flex">${button('', 'width: 120px')}<span class="f-hit"></span></div></div>`,
      '.f-hit { position: absolute; inset: -4px; }',
    );
    await expectFocusRingInside(target);
  });

  test('fails: a sticky column in the colour of the cell, with a blurred shadow, over the focused cell', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-sticky-scroller"><table class="f-table"><tbody><tr>
         <td><button type="button" class="f-btn f-in" data-testid="target" style="width: 140px">Focus me</button></td>
         <td><div style="width: 200px">Wide content</div></td>
         <td class="f-sticky"><div style="width: 120px; text-align: right">Actions</div></td>
       </tr></tbody></table></div>`,
      `.f-sticky-scroller { width: 240px; overflow: auto; background: #ffffff; }
       .f-table { border-collapse: separate; border-spacing: 0; font: 14px/1 sans-serif; }
       .f-table td { padding: 8px; background: #ffffff; }
       .f-table td.f-sticky { position: sticky; right: 0; box-shadow: -4px 0 8px rgb(0 0 0 / 0.15); }`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by <td> "Actions"$/);
  });

  test('fails: a fixed curtain in the colour of the page over everything', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button()}</div><div class="f-curtain"></div>`, '.f-curtain { position: fixed; inset: 0; background: #ffffff; }');
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by <div>$/);
  });

  test('fails: a positioned child of the owner covers the ring', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><button type="button" class="f-btn f-in" data-testid="target" style="position: relative; width: 120px">Focus me<span class="f-child"></span></button></div>`,
      '.f-child { position: absolute; left: 0; top: 0; bottom: 0; width: 20px; background: #ffffff; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by the owner's descendant <span>$/);
  });

  test('fails: a child with opacity (a layer) covers an outline ring', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><button type="button" class="f-btn f-in" data-testid="target" style="padding: 0; width: 120px"><span class="f-inner" style="opacity: 0.99">Focus me</span></button></div>`,
      '.f-inner { display: block; width: 100%; height: 34px; line-height: 34px; text-align: center; background: #ffffff; border-radius: 7px; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by the owner's descendant <span> "Focus me"$/);
  });

  test('a child in flow with a background: under an outline ring it covers nothing, over an inset box-shadow ring it does', async ({ page }) => {
    const html = (cls: string) =>
      `<div class="f-row"><button type="button" class="f-btn ${cls}" data-testid="target" style="padding: 0; width: 120px"><span class="f-inner">Focus me</span></button></div>`;
    const css = `.f-inner { display: block; width: 100%; height: 34px; line-height: 34px; text-align: center; background: #ffffff; }
       .f-btn.f-shadow-ring:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--color-rop-focus); }`;
    await expectFocusRingInside(await mount(page, html('f-in'), css));
    await expect(expectFocusRingInside(await mount(page, html('f-shadow-ring'), css))).rejects.toThrow(/the ring is covered at .* by the owner's descendant <span> "Focus me"$/);
  });

  test('fails: an ancestor\'s ::before strip over part of the control; a tint over the whole of it is a backdrop', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row"><div class="f-wrap">${button('', 'width: 120px')}</div></div>`,
      `.f-wrap { position: relative; display: inline-flex; }
       .f-wrap::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 20px; background: #ffffff; }`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by <div> "Focus me"$/);
  });

  test('fails: an ancestor clip-path cuts the control (inset: the clip edge; another shape: the hit test)', async ({ page }) => {
    const target = await mount(page, `<div class="f-row"><div style="display: inline-flex; clip-path: inset(0 30px 0 0)">${button('', 'width: 120px')}</div></div>`);
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring overlaps the right clip edge of the ancestor <div> "Focus me" \(clip-path inset\(0px 30px 0px 0px\)\) by 30\.0px/);
    // A percentage is of the ancestor's width: 25% of 120px.
    const percent = await mount(page, `<div class="f-row"><div style="display: inline-flex; clip-path: inset(0 25% 0 0)">${button('', 'width: 120px')}</div></div>`);
    await expect(expectFocusRingInside(percent)).rejects.toThrow(/ring overlaps the right clip edge of the ancestor <div> "Focus me" \(clip-path inset\(0px 25% 0px 0px\)\) by 30\.0px/);
    const circle = await mount(page, `<div class="f-row"><div style="display: inline-flex; clip-path: circle(40px)">${button('', 'width: 120px')}</div></div>`);
    await expect(expectFocusRingInside(circle)).rejects.toThrow(/the ring is cut at .*: the owner is not drawn there \(clipped by the clip-path circle\(40px\) of the ancestor <div> "Focus me"\)/);
  });

  test('fails: a clip-path on the owner itself cuts its ring', async ({ page }) => {
    const target = await mount(page, `<div class="f-row">${button('', 'width: 120px; clip-path: inset(0 0 0 20px)')}</div>`);
    await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is cut at .*: the owner is not drawn there \(clipped by the clip-path inset\(0px 0px 0px 20px\) of the owner\)/);
  });

  for (const contain of ['paint', 'strict', 'content']) {
    test(`fails: an ancestor with contain: ${contain} cuts the control`, async ({ page }) => {
      const target = await mount(page, `<div class="f-row"><div style="contain: ${contain}; width: 80px; height: 40px">${button('', 'width: 120px')}</div></div>`);
      await expect(expectFocusRingInside(target)).rejects.toThrow(new RegExp(`ring overlaps the right clip edge of the ancestor <div> "Focus me" \\(contain ${contain}\\) by \\d+\\.\\dpx`));
    });
  }

  test('fails: a mask on an ancestor cannot be measured', async ({ page }) => {
    const target = await mount(page, `<div class="f-row"><div style="mask-image: linear-gradient(to right, black 50%, transparent)">${button()}</div></div>`);
    await expect(expectFocusRingInside(target)).rejects.toThrow(/cannot measure the ring of the owner .*: its ancestor <div> "Focus me" has a mask \(mask-image linear-gradient/);
  });

  for (const [name, rule] of [
    ['transform: scale(0.5)', 'transform: scale(0.5)'],
    ['scale: 0.5', 'scale: 0.5'],
    ['rotate: 10deg', 'rotate: 10deg'],
    ['transform: rotate(10deg)', 'transform: rotate(10deg)'],
  ] as const) {
    test(`fails: an ancestor with ${name} draws the ring at another size`, async ({ page }) => {
      const target = await mount(page, `<div class="f-row"><div style="${rule}">${button()}</div></div>`);
      await expect(expectFocusRingInside(target)).rejects.toThrow(/cannot measure the ring of the owner .*: its ancestor <div> "Focus me" is scaled or rotated/);
    });
  }

  test('passes: an ancestor that is only translated (a centred dialog)', async ({ page }) => {
    const target = await mount(page, `<div class="f-row"><div style="transform: translate(10px, 4px)">${button()}</div></div>`);
    await expectFocusRingInside(target);
  });

  // Each style that paints a child as a layer, over the owner's outline (checked in Chromium).
  for (const style of [
    'position: relative',
    'opacity: 0.99',
    'transform: translateX(0)',
    'translate: 0px 0px',
    'scale: 1',
    'rotate: 0deg',
    'perspective: 100px',
    'filter: saturate(1)',
    'backdrop-filter: blur(1px)',
    'mix-blend-mode: multiply',
    'isolation: isolate',
    'clip-path: inset(0)',
    'mask-image: linear-gradient(black, black)',
    'contain: paint',
    'will-change: transform',
  ]) {
    test(`fails: a child with ${style} is a layer over an outline ring`, async ({ page }) => {
      const target = await mount(
        page,
        `<div class="f-row"><button type="button" class="f-btn f-in" data-testid="target" style="padding: 0; width: 120px"><span class="f-inner" style="${style}">Focus me</span></button></div>`,
        '.f-inner { display: block; width: 100%; height: 34px; line-height: 34px; text-align: center; background: #ffffff; }',
      );
      await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by the owner's descendant <span> "Focus me"$/);
    });
  }

  for (const [name, outer, inner, covered] of [
    ['on a negative z-index, with a layer on a positive one inside it', 'position: relative; z-index: -1', 'position: relative; z-index: 10', false],
    ['on a negative z-index inside a layer without one', 'position: relative', 'position: relative; z-index: -1', true],
  ] as const) {
    test(`${covered ? 'fails' : 'passes'}: a child ${name}, and its pixels agree`, async ({ page }) => {
      const target = await mount(
        page,
        `<div class="f-row"><button type="button" class="f-btn f-in" data-testid="target" style="padding: 0; width: 120px; isolation: isolate"><span class="f-inner" style="${outer}${covered ? '; isolation: isolate; background: none' : ''}"><span class="f-inner" style="${inner}">Focus me</span></span></button></div>`,
        '.f-inner { display: block; width: 100%; height: 34px; line-height: 34px; text-align: center; background: #ffffff; }',
      );
      if (covered) await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by the owner's descendant <span> "Focus me"$/);
      else await expectFocusRingInside(target);
      await keyboardFocus(page, target);
      const box = (await target.boundingBox())!;
      const [line] = await pixelsAt(page, [[box.x + box.width / 2, box.y + 1]]);
      expect(line).toEqual(covered ? [255, 255, 255] : await colourOf(page, '--color-rop-focus'));
    });
  }

  // Each way a transparent element can still paint over the ring: a border, an inset box-shadow, a backdrop filter, what
  // its ::before draws, an svg. A positioned child of the owner (a neighbour drawing those would be a contact first).
  for (const [name, css] of [
    ['a border', '.f-paint { border: 3px solid #ffffff; box-sizing: border-box; }'],
    ['an inset box-shadow', '.f-paint { box-shadow: inset 0 0 0 4px #ffffff; }'],
    ['a backdrop filter', '.f-paint { backdrop-filter: blur(2px); }'],
    ['a ::before strip', ".f-paint::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 20px; background: #ffffff; }"],
  ] as const) {
    test(`fails: a transparent positioned child that paints ${name} over the ring`, async ({ page }) => {
      const target = await mount(
        page,
        `<div class="f-row"><button type="button" class="f-btn f-in" data-testid="target" style="position: relative; width: 120px">Focus me<span class="f-paint"></span></button></div>`,
        `.f-paint { position: absolute; left: -1px; top: -1px; bottom: -1px; width: 60px; } ${css}`,
      );
      await expect(expectFocusRingInside(target)).rejects.toThrow(/the ring is covered at .* by the owner's descendant <span>$/);
      // Without what it paints, the same child covers nothing.
      await page.addStyleTag({ content: '.f-paint { border: none !important; box-shadow: none !important; backdrop-filter: none !important; } .f-paint::before { content: none !important; }' });
      await expectFocusRingInside(target);
    });
  }

  test('fails: a positioned svg over the ring; passes when the svg is fully transparent (opacity: 0)', async ({ page }) => {
    const html = (style: string) =>
      `<div class="f-row"><button type="button" class="f-btn f-in" data-testid="target" style="position: relative; width: 120px">Focus me<svg class="f-icon" style="${style}" viewBox="0 0 20 36"></svg></button></div>`;
    const css = '.f-icon { position: absolute; left: -1px; top: -1px; width: 20px; height: 36px; }';
    await expect(expectFocusRingInside(await mount(page, html(''), css))).rejects.toThrow(/the ring is covered at .* by the owner's descendant <svg>$/);
    await expectFocusRingInside(await mount(page, html('opacity: 0'), css));
  });

  test('outside the box (allowOutset): a layer covers the ring when it is painted after the owner, not when it is painted before it', async ({ page }) => {
    const html = (owner: string, before: boolean, z = '') => {
      const cover = `<span class="f-band" style="${z}"></span>`;
      return `<div class="f-row" style="position: relative; z-index: 0">${before ? cover : ''}<button type="button" class="f-btn f-out" data-testid="target" style="${owner}">Focus me</button>${before ? '' : cover}</div>`;
    };
    const css = `.f-btn.f-out:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: 2px; }
       .f-band { position: absolute; left: 0; right: 0; top: 0; height: 15px; background: #ffffff; }`;
    // A later layer, and an earlier one over an owner in flow: painted over the outline.
    await expect(expectFocusRingInside(await mount(page, html('', false), css), { allowOutset: 2 })).rejects.toThrow(/the ring is covered at .* on its top side by <span>$/);
    await expect(expectFocusRingInside(await mount(page, html('', true), css), { allowOutset: 2 })).rejects.toThrow(/the ring is covered at .* on its top side by <span>$/);
    // A later layer over a positioned owner: painted over the outline too.
    await expect(expectFocusRingInside(await mount(page, html('position: relative', false), css), { allowOutset: 2 })).rejects.toThrow(/the ring is covered at .* on its top side by <span>$/);
    // An earlier layer below a positioned owner, and a layer with a negative z-index: painted below the outline.
    await expectFocusRingInside(await mount(page, html('position: relative', true), css), { allowOutset: 2 });
    await expectFocusRingInside(await mount(page, html('', false, 'z-index: -1'), css), { allowOutset: 2 });
  });

  test('passes: a neighbour that reaches over the control but is cut away by a clip-path or contain: paint ancestor', async ({ page }) => {
    for (const clip of ['clip-path: inset(0)', 'contain: paint']) {
      const target = await mount(
        page,
        `<div class="f-row" style="gap: 0">${button()}<div style="${clip}; margin-left: 2px; width: 80px; display: flex"><button type="button" class="f-btn" style="margin-left: -12px; flex: none">Next</button></div></div>`,
      );
      await expectFocusRingInside(target);
    }
  });

  test('passes: an inset box-shadow ring is drawn inside the border (a 4px border, a neighbour touching the box)', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="f-row" style="gap: 0">${button('f-thick')}<button type="button" class="f-btn">Next</button></div>`,
      '.f-btn.f-thick { border-width: 4px; } .f-btn.f-thick:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--color-rop-focus); }',
    );
    await expectFocusRingInside(target);
  });

  test('passes: an inset box-shadow ring under the backdrop tint of an ancestor (its ::before over the whole owner)', async ({ page }) => {
    await gotoStory(page, 'internal-geometryfixtures--focus-inside-quiet-surroundings');
    await page.addStyleTag({ content: '[data-testid="target"]:focus-visible { outline: none !important; box-shadow: inset 0 0 0 2px var(--color-rop-focus) !important; }' });
    await expectFocusRingInside(page.getByTestId('target'));
  });

  test('passes: an ancestor translated in 3D; fails: one rotated in 3D', async ({ page }) => {
    await expectFocusRingInside(await mount(page, `<div class="f-row"><div style="transform: translate3d(10px, 4px, 1px)">${button()}</div></div>`));
    await expect(expectFocusRingInside(await mount(page, `<div class="f-row"><div style="transform: rotateX(20deg)">${button()}</div></div>`))).rejects.toThrow(
      /its ancestor <div> "Focus me" is scaled or rotated \(transform matrix3d/,
    );
  });

  test('fails: a 1px divider touching the ring is a contact, however thin', async ({ page }) => {
    const target = await mount(page, `<div class="f-row" style="gap: 0">${button()}<div class="f-divider"></div></div>`, '.f-divider { width: 1px; height: 36px; background: #7b8fa5; }');
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring 0\.0px from the background of the <div> \(on its right\)/);
  });

  test('fails: an absolute neighbour is not cut by a static overflow: hidden wrapper that is not its containing block', async ({ page }) => {
    // The row is the neighbour's containing block; the 0 x 0 wrapper with overflow: hidden in between clips nothing of it.
    const target = await mount(
      page,
      `<div class="f-row" style="position: relative">${button('', 'width: 120px')}<div style="overflow: hidden; width: 0; height: 0"><button type="button" class="f-btn f-abs">Next</button></div></div>`,
      '.f-abs { position: absolute; left: 136px; top: 16px; }',
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring 0\.0px from <button> "Next" \(on its right\)/);
  });

  test('the backdrop is the nearest background around the owner: a strip in that colour is no line, one in an outer colour is', async ({ page }) => {
    const html = (strip: string) =>
      `<div style="background: rgb(238, 241, 244); padding: 16px"><div class="f-row" style="gap: 0; background: rgb(250, 240, 200)">${button()}<div style="width: 36px; height: 36px; background: ${strip}"></div></div></div>`;
    await expectFocusRingInside(await mount(page, html('rgb(250, 240, 200)')));
    await expect(expectFocusRingInside(await mount(page, html('rgb(238, 241, 244)')))).rejects.toThrow(/ring 0\.0px from the background of the <div> \(on its right\)/);
  });

  test('fails: an owner that fills a group drawn by a 1px contour box-shadow touches that contour; 1px of padding passes', async ({ page }) => {
    const html = (padding: string) =>
      `<div class="f-row"><div class="f-group" style="padding: ${padding}">${button('', 'border-color: transparent')}</div></div>`;
    const css = '.f-group { display: flex; box-shadow: 0 0 0 1px #7b8fa5; border-radius: 8px; }';
    await expect(expectFocusRingInside(await mount(page, html('0'), css))).rejects.toThrow(/ring 0\.0px from the box-shadow line of the ancestor <div> "Focus me"/);
    await expectFocusRingInside(await mount(page, html('1px'), css));
  });
});
