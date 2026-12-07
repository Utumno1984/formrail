// TEMPORARY (ticket #932): one summary image per colour option, built from the captured crops (phone, ratio 3).
//   IN=/path/to/img OUT=/path/to/summary node docs/review/932/compose.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const IN = process.env.IN;
const OUT = process.env.OUT;
const dir = `${IN}/phone-375-r3`;
const TITLES = {
  today: 'Today (reference): border #7b8fa5, label #1d2d3e',
  a: '(a) border = text colour #1d2d3e',
  b: '(b) neutral ink, about #4a5765',
  c: '(c) primary outline #0a6ed1',
  dnavy: '(d) navy ink, about #154779',
  dteal: '(d) dark teal #1c5c66',
};
const STROKES = { s1: 'S1: 1px border, label 400', s2: 'S2: 1px border, label 500', s3: 'S3: 2px border, label 600' };
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1125, height: 800 }, deviceScaleFactor: 1 });
for (const [option, title] of Object.entries(TITLES)) {
  const parts = Object.entries(STROKES)
    .map(
      ([s, label]) => `
    <h2>${label}</h2>
    <p>Rest and unavailable, on surface (fields F1 and F2, actions, icon-only, pills)</p>
    <img src="file://${dir}/${option}-${s}-surface-rest.png">
    <p>Real pointer hover on Cancel, on surface-subtle</p>
    <img src="file://${dir}/${option}-${s}-surface-subtle-hover-secondary.png">
    <p>Real pointer hover on an unchecked pill, on surface</p>
    <img src="file://${dir}/${option}-${s}-surface-hover-pill.png">`,
    )
    .join('');
  writeFileSync(
    `${OUT}/${option}.html`,
    `<body style="margin:0;padding:30px;font:36px Roboto,Arial,sans-serif;width:1065px;background:#fff"><h1 style="font-size:54px">${title}</h1>${parts}<style>h2{font-size:45px;margin:60px 0 6px;border-top:6px solid #1d2d3e;padding-top:18px}p{font-size:30px;color:#556b82;margin:18px 0 6px}img{display:block;border:3px solid #eee}</style></body>`,
  );
  await page.goto(`file://${OUT}/${option}.html`);
  await page.waitForLoadState('load');
  await page.screenshot({ path: `${OUT}/summary-${option}.png`, fullPage: true });
}
await browser.close();
console.log('composed');
