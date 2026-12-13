// TEMPORARY (ticket #932): captures the comparison fixture `Internal/ControlInkComparison`. Removed before merge,
// together with the images next to it.
//   BASE=http://localhost:6013 OUT=/path node docs/review/932/capture.mjs
// Per viewport (375 px at ratio 3, 1280 px at ratio 1) and per colour option: the full page, every stroke x surface
// composition at rest, the controls zone with a REAL pointer hover (secondary button, icon-only button, unchecked
// pill), the calendar days, and metrics.json (computed colours, widths, weights, outer sizes, label stems).
/* global document, window, getComputedStyle -- used inside page.evaluate callbacks (browser context) */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://localhost:6013';
const OUT = process.env.OUT ?? '/tmp/932';
const OPTIONS = ['today', 'a', 'b', 'c', 'dnavy', 'dteal'];
const STROKES = ['s1', 's2', 's3'];
const SURFACES = ['surface', 'surface-subtle'];
const VIEWPORTS = [
  { name: 'phone-375-r3', width: 375, height: 900, dpr: 3 },
  { name: 'desktop-1280-r1', width: 1280, height: 900, dpr: 1 },
];
const only = process.env.ONLY_VIEWPORT;

const url = (option, calendar) =>
  `${BASE}/iframe.html?id=internal-controlinkcomparison--comparison&viewMode=story&args=option:${option};strokes:all;calendar:${calendar ? '!true' : '!false'}`;

async function ready(page) {
  await page.waitForSelector('[data-fx-root]');
  await page.evaluate(async () => {
    await document.fonts.load('400 14px FxRoboto');
    await document.fonts.load('500 14px FxRoboto');
    await document.fonts.load('600 14px FxRoboto');
    await document.fonts.load('700 14px FxRoboto');
    await document.fonts.ready;
  });
  await page.mouse.move(0, 0);
}

async function clipShot(page, locator, path) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  await page.screenshot({ path, fullPage: true, clip: { x: box.x + scroll.x, y: box.y + scroll.y, width: box.width, height: box.height } });
}

const measure = (page) =>
  page.evaluate(() => {
    const out = {};
    for (const panel of document.querySelectorAll('[data-fx-stroke-panel]')) {
      const stroke = panel.getAttribute('data-stroke');
      const rows = [];
      for (const el of panel.querySelectorAll('[data-fx-surface="surface"] :is([data-fx-ink], button[aria-haspopup="dialog"], [data-fx-size])')) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        rows.push({
          what: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24),
          disabled: el.matches(':disabled,[aria-disabled="true"]'),
          borderTop: cs.borderTopWidth,
          borderColor: cs.borderTopColor,
          color: cs.color,
          weight: cs.fontWeight,
          boxSizing: cs.boxSizing,
          outerW: Math.round(r.width * 100) / 100,
          outerH: Math.round(r.height * 100) / 100,
        });
      }
      out[stroke] = rows;
    }
    return out;
  });

const stems = (page) =>
  page.evaluate(() => {
    // Stem of the letter "l": ink summed across one row of a canvas, in CSS px (ratio 8 for precision).
    const stem = (family, weight, px) => {
      const scale = 8;
      const c = document.createElement('canvas');
      c.width = 60 * scale;
      c.height = 60 * scale;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.scale(scale, scale);
      g.fillStyle = '#000';
      g.font = `${weight} ${px}px ${family}`;
      g.textBaseline = 'alphabetic';
      g.fillText('l', 20, 40);
      const y = Math.round((40 - px * 0.35) * scale);
      const row = g.getImageData(0, y, c.width, 1).data;
      let ink = 0;
      for (let x = 0; x < c.width; x++) ink += row[x * 4 + 3] / 255;
      return Math.round((ink / scale) * 100) / 100;
    };
    const faces = { 'Roboto (fixture, variable 400-700)': 'FxRoboto', 'Liberation Sans (Linux fallback)': '"Liberation Sans"', 'sans-serif (this machine)': 'sans-serif' };
    const table = {};
    for (const [name, family] of Object.entries(faces)) {
      table[name] = {};
      for (const px of [14, 16]) for (const w of [400, 500, 600, 700]) table[name][`${px}px ${w}`] = stem(family, w, px);
    }
    return table;
  });

const browser = await chromium.launch();
const metrics = {};
for (const vp of VIEWPORTS.filter((v) => !only || v.name === only)) {
  const dir = `${OUT}/${vp.name}`;
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr });
  const page = await context.newPage();
  metrics[vp.name] = {};
  for (const option of OPTIONS) {
    await page.goto(url(option, false));
    await ready(page);
    await clipShot(page, page.locator('[data-fx-root]'), `${dir}/${option}-full.png`);
    metrics[vp.name][option] = await measure(page);
    for (const stroke of STROKES) {
      for (const surface of SURFACES) {
        const section = page.locator(`[data-stroke="${stroke}"] [data-fx-surface="${surface}"]`);
        await page.mouse.move(0, 0);
        await clipShot(page, section, `${dir}/${option}-${stroke}-${surface}-rest.png`);
        const zone = section.locator('[data-fx-zone]');
        for (const kind of ['secondary', 'icon', 'pill']) {
          const target = section.locator(`[data-fx-hover="${kind}"]`).first();
          await target.scrollIntoViewIfNeeded();
          await target.hover();
          const hovered = await target.evaluate((el) => el.matches(':hover'));
          if (!hovered) throw new Error(`no real hover on ${kind} (${option} ${stroke} ${surface})`);
          await clipShot(page, zone, `${dir}/${option}-${stroke}-${surface}-hover-${kind}.png`);
        }
        await page.mouse.move(0, 0);
      }
    }
    await page.goto(url(option, true));
    await ready(page);
    for (const stroke of STROKES) {
      for (const surface of SURFACES) {
        const cal = page.locator(`[data-stroke="${stroke}"] [data-fx-surface="${surface}"] [data-fx-cal]`);
        await clipShot(page, cal, `${dir}/${option}-${stroke}-${surface}-calendar.png`);
      }
    }
  }
  await page.goto(url('b', false));
  await ready(page);
  metrics[vp.name].stems = await stems(page);
  await context.close();
}
await browser.close();
writeFileSync(`${OUT}/metrics.json`, JSON.stringify(metrics, null, 1));
console.log('done');
