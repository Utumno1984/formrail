import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass } from './helpers/story';

// Ticket #217: an icon (or a control drawn like one) next to a line of text is centred on the
// cap height of that line, measured in numbers at several device pixel ratios, not only by
// screenshot. The icon centre is its real layout box (SVG or native input); the cap centre is the
// real INK of the first capital letter of the text, read from the pixels of a screenshot (a font
// formula would hide exactly the per-font differences this test is about).
//
// Button is not in the list: its icon stays on the box centre while the plain-text label is moved
// 1px up (deliberate, covered by e2e/button.spec.ts).

const STORY = 'internal-icontextalignment--all-pairs';
// Cases rendered in a portal (or only once opened) cannot share the AllPairs page: each has its own
// story, the play function of which tags the portaled node as a `data-align-case`.
const PORTALED_STORIES = [
  'internal-icontextalignment--toast-pair',
  'internal-icontextalignment--select-option-pair',
  'internal-icontextalignment--combobox-option-pair',
];
// Half a device pixel of quantisation of the ink at 1x, plus anti-aliasing: well below the 1-3px
// offsets this test guards against (WenQuanYi Zen Hei: +2px before the fix, Text icons: +1.2-2px).
const TOLERANCE = 0.75;

// StatusBadge moves its warning triangle up by 4% of the icon's own height (`[translate:0_-4%]` on
// the svg): a deliberate optical correction calibrated on 05/11 (commit 087506b) and pinned by
// e2e/status-badge-optical.spec.ts. This test checks the shared cap-height centring underneath, so
// that declared shift is taken out of the measure: the declared fraction times the svg height
// measured on the page (no px constant), and the tolerance stays the same as for every other case.
const DECLARED_OPTICAL_SHIFT: Record<string, number> = {
  'status-badge-warning': -0.04,
};

// Sub-pixel positions of the whole fixture (CSS px added to the top padding of #storybook-root).
// Chromium snaps the text baseline to the pixel grid while an icon keeps its fractional position,
// so the offset depends on where the line falls: measuring a single position can pass by chance
// (#610: the warning badge passed on main at a near-integer top and failed when it moved to .5).
const SUBPIXEL_SHIFTS = [0, 0.25, 0.5, 0.75];

// Cases measured with the extreme-metrics font: every CapIconSlot consumer except the ones whose
// own e2e covers them (badges, Text, Button).
const CROSS_FONT_CASES = [
  'checkbox',
  'switch',
  'radio',
  'message-strip',
  'field-message-error',
  'list-report-sort-arrow',
  'object-page-footer',
  'toast',
  'select-option',
  'combobox-option',
];

interface Measure {
  name: string;
  iconCentre: number;
  iconHeight: number;
  capCentre: number | null;
  capChar: string;
}

async function measure(page: Page, dpr: number): Promise<Measure[]> {
  await page.evaluate(() => document.fonts.ready);
  const png = (
    await page.screenshot({
      fullPage: true,
      scale: 'device',
      animations: 'disabled',
    })
  ).toString('base64');
  return page.evaluate(
    async ({ png, dpr }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const sx = window.scrollX;
      const sy = window.scrollY;

      // Vertical centre (CSS px, viewport) of the longest run of ink rows inside `r`; background =
      // most frequent colour of the block, so a tinted badge background is not ink.
      const inkCentre = (r: { left: number; right: number; top: number; bottom: number }): number | null => {
        // Rounded, not floor/ceil: the window must not reach into the next glyph's pixel column
        // ("A" at 10..18.02 would pull in the column where the "p" of "Ap" has its stem, and the
        // longest ink run would then be the descender, shifting the centre by ~1.5px at 1x).
        const x0 = Math.round((r.left + sx) * dpr);
        const x1 = Math.round((r.right + sx) * dpr);
        const y0 = Math.round((r.top + sy) * dpr);
        const y1 = Math.round((r.bottom + sy) * dpr);
        const w = x1 - x0;
        const h = y1 - y0;
        if (w <= 0 || h <= 0) return null;
        const d = g.getImageData(x0, y0, w, h).data;
        const freq = new Map<number, number>();
        let bg = [d[0]!, d[1]!, d[2]!];
        let best = 0;
        for (let i = 0; i < d.length; i += 4) {
          const k = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
          const n = (freq.get(k) ?? 0) + 1;
          freq.set(k, n);
          if (n > best) {
            best = n;
            bg = [d[i]!, d[i + 1]!, d[i + 2]!];
          }
        }
        let top = -1;
        let bot = -1;
        let runTop = -1;
        for (let y = 0; y <= h; y++) {
          let ink = false;
          if (y < h) {
            for (let x = 0; x < w && !ink; x++) {
              const i = (y * w + x) * 4;
              const diff = (Math.abs(d[i]! - bg[0]!) + Math.abs(d[i + 1]! - bg[1]!) + Math.abs(d[i + 2]! - bg[2]!)) / 765;
              ink = diff > 0.15;
            }
          }
          if (ink && runTop < 0) runTop = y;
          if (!ink && runTop >= 0) {
            if (top < 0 || y - runTop > bot + 1 - top) {
              top = runTop;
              bot = y - 1;
            }
            runTop = -1;
          }
        }
        if (top < 0) return null;
        return (y0 + (top + bot + 1) / 2) / dpr - sy;
      };

      return Array.from(document.querySelectorAll<HTMLElement>('[data-align-case]')).map((c) => {
        const icon = c.querySelector(c.dataset.alignIcon!)!.getBoundingClientRect();
        const textEl = c.querySelector(c.dataset.alignText!)!;
        const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode() as Text | null;
        while (node && !node.data.trim()) node = walker.nextNode() as Text | null;
        const s = node!.data;
        const idx = s.search(/[A-Z0-9]/);
        const range = document.createRange();
        range.setStart(node!, idx);
        range.setEnd(node!, idx + 1);
        const ch = range.getBoundingClientRect();
        const t = textEl.getBoundingClientRect();
        return {
          name: c.dataset.alignCase!,
          iconCentre: icon.top + icon.height / 2,
          iconHeight: icon.height,
          capCentre: inkCentre({
            left: ch.left,
            right: ch.right,
            top: Math.max(ch.top, t.top),
            bottom: Math.min(ch.bottom, t.bottom),
          }),
          capChar: s[idx]!,
        };
      });
    },
    { png, dpr },
  );
}

/**
 * Removes the `@supports (top: 1cap)` rules from the live stylesheets, which is what a browser
 * without the `cap` unit (Safari < 17.2) does when it drops the block. Returns how many were removed.
 */
async function removeCapSupportRules(page: Page): Promise<number> {
  return page.evaluate(() => {
    let n = 0;
    // Tailwind nests the rules inside `@layer`, so walk the groups recursively.
    const strip = (owner: CSSStyleSheet | CSSGroupingRule): void => {
      for (let i = owner.cssRules.length - 1; i >= 0; i--) {
        const rule = owner.cssRules[i]!;
        if (rule instanceof CSSSupportsRule && /1cap/.test(rule.conditionText)) {
          owner.deleteRule(i);
          n++;
        } else if (rule instanceof CSSGroupingRule) {
          strip(rule);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        strip(sheet);
      } catch {
        // cross-origin sheet: not ours
      }
    }
    return n;
  });
}

for (const dpr of [1, 2, 3]) {
  test.describe(`icon/text alignment at ${dpr}x`, () => {
    test.use({ deviceScaleFactor: dpr, viewport: { width: 800, height: 900 } });

    test('every icon is centred on the cap height of its text line', async ({ page }) => {
      await expectPlayToPass(page, STORY);
      const base = await page.evaluate(() => ({
        padding: getComputedStyle(document.getElementById('storybook-root')!).paddingTop,
        top: document.querySelector('[data-align-case]')!.getBoundingClientRect().top,
      }));
      for (const shift of SUBPIXEL_SHIFTS) {
        const where = `at ${dpr}x, fixture shifted by +${shift}px`;
        const top = await page.evaluate(
          ({ padding, shift }) => {
            document.getElementById('storybook-root')!.style.paddingTop = `calc(${padding} + ${shift}px)`;
            return document.querySelector('[data-align-case]')!.getBoundingClientRect().top;
          },
          { padding: base.padding, shift },
        );
        // The sweep is real: the fixture moved by exactly the sub-pixel amount asked for.
        expect(top - base.top, `fixture position ${where}`).toBeCloseTo(shift, 2);
        const rows = (await measure(page, dpr)).filter((r) => !r.name.startsWith('button-') && r.name !== 'pending-button');
        expect(
          rows.map((r) => r.name),
          where,
        ).toEqual([
          'status-badge-info',
          'status-badge-success',
          'status-badge-warning',
          'status-badge-error',
          'checkbox',
          'switch',
          'radio',
          'field-message-error',
          'message-strip',
          'list-report-sort-arrow',
          'object-page-footer',
          'spinner-inline-body',
          'text-caption-icon',
          'text-body-icon',
        ]);
        const offsets = rows.map((r) => ({
          name: r.name,
          capChar: r.capChar,
          offset:
            r.capCentre === null
              ? null
              : Math.round((r.iconCentre - (DECLARED_OPTICAL_SHIFT[r.name] ?? 0) * r.iconHeight - r.capCentre) * 100) / 100,
        }));
        for (const o of offsets) {
          expect(o.offset, `${o.name} (cap "${o.capChar}") ${where}: ${JSON.stringify(offsets)}`).not.toBeNull();
          expect(Math.abs(o.offset!), `${o.name} (cap "${o.capChar}") ${where}: ${JSON.stringify(offsets)}`).toBeLessThanOrEqual(TOLERANCE);
        }
      }
    });
  });
}

// The pending confirm button (Spinner + label, as in ConfirmDialog). Measured at 1x/2x/3x. Rule
// (maintainer decision): inside a Button the spinner follows the icon rule of the Button, the centre
// of the box, while the label sits 1px above it (OpticalLabel, e2e/button.spec.ts). Only inline in a
// line of text is the spinner centred on the capitals (case `spinner-inline-body`, swept above).
for (const dpr of [1, 2, 3]) {
  test.describe(`pending button at ${dpr}x`, () => {
    test.use({ deviceScaleFactor: dpr, viewport: { width: 800, height: 900 } });
    test('the spinner is on the box centre like a Button icon, the label ink 1px above it', async ({ page }) => {
      await expectPlayToPass(page, STORY);
      const row = (await measure(page, dpr)).find((r) => r.name === 'pending-button')!;
      const boxCentre = await page.evaluate(() => {
        const b = document.querySelector('[data-align-case="pending-button"] button')!.getBoundingClientRect();
        return b.top + b.height / 2;
      });
      expect(row.capCentre).not.toBeNull();
      const detail = JSON.stringify({ spinner: row.iconCentre, cap: row.capCentre, box: boxCentre });
      expect(Math.abs(row.iconCentre - boxCentre), `spinner vs box centre: ${detail}`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(row.capCentre! - (boxCentre - 1)), `label ink vs box centre - 1px: ${detail}`).toBeLessThanOrEqual(TOLERANCE);
    });
  });
}

test('the cap measure ignores ink that starts right after the letter, in the pixel column its box ends in', async ({ page }) => {
  // Regression: at 1x the measure window used to be floor(left)..ceil(right), so when the letter's
  // box ended just past a whole pixel (10..18.0156) the window took in the next pixel column, where
  // the stem of a following "p" ("Ap") starts. The longest ink run was then the descender instead of
  // the capital and the centre came out ~1.5px off. Reproduced font-independently: a tall bar (the
  // stand-in for a descender) laid out exactly in the column that follows the "A" box.
  await expectPlayToPass(page, STORY);
  const build = (left: number, bar: boolean, gap: number) =>
    page.evaluate(
      ({ left, bar, gap }) => {
        document.querySelectorAll('[data-align-case]').forEach((c) => c.remove());
        const c = document.createElement('div');
        c.dataset.alignCase = 'probe';
        c.dataset.alignIcon = 'svg';
        c.dataset.alignText = 'p';
        c.style.cssText = `position:absolute;left:${left}px;top:20.25px;font:14px/20px var(--font-rop-sans);color:#000;background:#fff;display:flex;align-items:center;gap:4px`;
        c.innerHTML =
          '<svg width="12" height="12"><rect width="12" height="12" fill="currentColor"/></svg>' +
          `<p style="margin:0">A<span style="display:inline-block;width:${bar ? 3 : 0}px;height:14px;vertical-align:top;margin-top:6px;margin-left:${gap}px;background:#000"></span></p>`;
        document.body.appendChild(c);
        const t = c.querySelector('p')!.firstChild as Text;
        const r = document.createRange();
        r.setStart(t, 0);
        r.setEnd(t, 1);
        return r.getBoundingClientRect().right;
      },
      { left, bar, gap },
    );
  const right0 = await build(0, false, 0);
  // Move the probe so the right edge of the "A" lands on N + 0.02 (as in the failing CI case), and
  // pull the bar back by that 0.02 so it starts exactly on pixel N.
  const left = Math.ceil(right0) + 20.02 - right0;
  await build(left, false, 0);
  const plain = (await measure(page, 1))[0]!;
  await build(left, true, -0.02);
  const barred = (await measure(page, 1))[0]!;
  expect(plain.capCentre).not.toBeNull();
  expect(barred.capCentre).not.toBeNull();
  expect(
    Math.abs(barred.capCentre! - plain.capCentre!),
    JSON.stringify({ plain: plain.capCentre, barred: barred.capCentre }),
  ).toBeLessThanOrEqual(0.25);
});

test('the alignment does not depend on the font: a font whose glyphs sit high in the line box', async ({ page }) => {
  // A font with an unusually large descent (glyphs high in the line box): line-box centring puts
  // the icon well below the capitals, cap centring does not care. Built from the local sans-serif
  // with `descent-override`, so no font file is needed.
  const rows: Measure[] = [];
  for (const story of [STORY, ...PORTALED_STORIES]) {
    await expectPlayToPass(page, story);
    await page.addStyleTag({
      content:
        "@font-face { font-family: 'RopHighGlyphs'; src: local('Liberation Sans'), local('Arial'), local('DejaVu Sans'), local('Helvetica'); ascent-override: 80%; descent-override: 60%; }" +
        ':root { --font-rop-sans: RopHighGlyphs, sans-serif !important; }',
    });
    await page.evaluate(() => document.fonts.ready);
    rows.push(...(await measure(page, 1)).filter((r) => CROSS_FONT_CASES.includes(r.name)));
  }
  // Explicit count: a component added to a fixture but not to this list (or dropped from a fixture)
  // fails here instead of going unmeasured.
  expect(rows).toHaveLength(CROSS_FONT_CASES.length);
  expect(rows.map((r) => r.name).sort()).toEqual([...CROSS_FONT_CASES].sort());
  for (const r of rows) {
    expect(r.capCentre, r.name).not.toBeNull();
    expect(Math.abs(r.iconCentre - r.capCentre!), `${r.name}: icon ${r.iconCentre} cap ${r.capCentre}`).toBeLessThanOrEqual(TOLERANCE);
  }
});

test('without `cap` support the inline spinner falls back to 0.35em and still sits within 1px of the capitals', async ({ page }) => {
  // Progressive-enhancement rule (design-system-spec §1.13.6): the branch Safari < 17.2 takes. The
  // `@supports (top: 1cap)` rules are removed from the live stylesheets, which is what a browser
  // without the unit does when it drops the block.
  await expectPlayToPass(page, STORY);
  expect(await removeCapSupportRules(page), 'the @supports (top:1cap) rules were found and removed').toBeGreaterThan(0);
  const probe = await page.evaluate(() => {
    const root = document.querySelector('[data-align-case="spinner-inline-body"] p > span')!;
    const cs = getComputedStyle(root);
    return { align: parseFloat(cs.verticalAlign), fontSize: parseFloat(cs.fontSize), height: parseFloat(cs.height) };
  });
  // Fallback: vertical-align = 0.35em - size / 2.
  expect(probe.align).toBeCloseTo(0.35 * probe.fontSize - probe.height / 2, 1);
  const row = (await measure(page, 1)).find((r) => r.name === 'spinner-inline-body')!;
  expect(row.capCentre).not.toBeNull();
  // The documented approximation: not the 0.75px of the cap rule, but never the 1.2-2px of the x-height middle.
  expect(Math.abs(row.iconCentre - row.capCentre!), JSON.stringify(row)).toBeLessThanOrEqual(1);
});

// A Spinner given a custom size through `--rop-spinner-size` (a class or `style`), inline in a line
// of text: the cap-height length reads the variable, so the ring stays on the capitals whatever the
// size. Before the variable, the length used the `size` prop's token, so a larger box sat
// (box - token) / 2 too low (-9.5px for a 40px box with `size="md"`).
const CUSTOM_SIZE_STORY = 'internal-icontextalignment--spinner-custom-size';
const CUSTOM_SIZE_CASES = ['spinner-custom-size-class', 'spinner-custom-size-style', 'spinner-custom-size-style-xs'];

test.describe('spinner with a custom size inline in text at 1x', () => {
  test.use({ deviceScaleFactor: 1, viewport: { width: 800, height: 900 } });

  for (const branch of ['cap', 'fallback'] as const) {
    const title = branch === 'cap' ? 'with `cap`' : 'without `cap` (0.35em fallback)';
    test(`${title}: centred on the capitals within ${TOLERANCE}px at every sub-pixel shift`, async ({ page }) => {
      // The play function checks the boxes really are 36, 40 and 28px (not the `size` prop's token).
      await expectPlayToPass(page, CUSTOM_SIZE_STORY);
      if (branch === 'fallback') {
        expect(await removeCapSupportRules(page), 'the @supports (top:1cap) rules were found and removed').toBeGreaterThan(0);
      }
      // The length really is the expected branch, computed from the custom size.
      const probes = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[data-align-case] p > span')).map((el) => {
          const cs = getComputedStyle(el);
          const probe = document.createElement('span');
          probe.style.cssText = 'position:absolute;height:1cap';
          el.parentElement!.appendChild(probe);
          const cap = probe.getBoundingClientRect().height;
          probe.remove();
          return { align: parseFloat(cs.verticalAlign), fontSize: parseFloat(cs.fontSize), height: el.getBoundingClientRect().height, cap };
        }),
      );
      expect(probes.map((p) => p.height)).toEqual([36, 40, 28]);
      for (const p of probes) {
        const expected = branch === 'cap' ? 0.5 * p.cap - p.height / 2 : 0.35 * p.fontSize - p.height / 2;
        expect(p.align, JSON.stringify(p)).toBeCloseTo(expected, 1);
      }
      const base = await page.evaluate(() => ({
        padding: getComputedStyle(document.getElementById('storybook-root')!).paddingTop,
        top: document.querySelector('[data-align-case]')!.getBoundingClientRect().top,
      }));
      for (const shift of SUBPIXEL_SHIFTS) {
        const where = `${branch}, fixture shifted by +${shift}px`;
        const top = await page.evaluate(
          ({ padding, shift }) => {
            document.getElementById('storybook-root')!.style.paddingTop = `calc(${padding} + ${shift}px)`;
            return document.querySelector('[data-align-case]')!.getBoundingClientRect().top;
          },
          { padding: base.padding, shift },
        );
        expect(top - base.top, `fixture position ${where}`).toBeCloseTo(shift, 2);
        const rows = await measure(page, 1);
        expect(rows.map((r) => r.name), where).toEqual(CUSTOM_SIZE_CASES);
        const offsets = rows.map((r) => ({
          name: r.name,
          offset: r.capCentre === null ? null : Math.round((r.iconCentre - r.capCentre) * 100) / 100,
        }));
        for (const o of offsets) {
          expect(o.offset, `${o.name} ${where}: ${JSON.stringify(offsets)}`).not.toBeNull();
          expect(Math.abs(o.offset!), `${o.name} ${where}: ${JSON.stringify(offsets)}`).toBeLessThanOrEqual(TOLERANCE);
        }
      }
    });
  }
});
