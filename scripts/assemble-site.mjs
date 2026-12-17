#!/usr/bin/env node
// Assembles the folder published on GitHub Pages (ticket #380):
//
//   site/
//     index.html                the landing page (ticket #382); it also forwards old Storybook links to storybook/
//     landing.css, copy.js, favicon.svg   the landing's own assets (copy.js: optional "Copy command" button)
//     count.js                  the visit counter (ticket #1028): no cookie, nothing stored; on the landing, teams/,
//                               articles/ and the two Storybooks, never on privacy/, license/, refund/ and 404.html
//     tokens.css                the design tokens of the published theme, as plain :root variables
//     teams/index.html          Pro for teams: license, price, early access CTA (ticket #490)
//     privacy/index.html        privacy notice (GDPR art. 13), no cookies / no tracking, visit counter, browser storage
//     refund/index.html         the refund policy (ticket #692): 14 days, no reason, whoever you are
//     license/index.html        the Formrail Pro license terms (ticket #691); same text as packages/pro/LICENSE
//     articles/                 index, <slug>/ pages and feed.xml (Atom) built from site-root/articles/*.html
//                               (ticket #698, see scripts/articles.mjs); absent when there is no published article
//     iframe.html               redirects old story-renderer links to storybook/iframe.html
//     404.html                  static, no script (cannot loop)
//     CNAME                     the custom domain (formrail.dev); Pages ignores it on Actions deploys, it keeps the repo reproducible
//     .nojekyll                 Pages must not run Jekyll over Storybook's underscore-prefixed files
//     storybook/                the Free Storybook (storybook-static/)
//     pro/                      the Pro demo Storybook (storybook-static-pro/, ticket #381)
//
// Usage: node scripts/assemble-site.mjs [--strict]   (after `npm run build`, `npm run build-storybook` and
// `npm run build-storybook:pro`). --strict, used by the deploy, fails while the early access form URL or the
// privacy email in scripts/site-config.mjs is still a placeholder.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertConfigPublishable } from './check-site-config.mjs';
import { loadArticles, renderArticles, renderArticlesLinks } from './articles.mjs';
import {
  DESIGN_PARTNER_SEATS,
  DESIGN_PARTNER_URL,
  EARLY_ACCESS_URL,
  EXPECTED_PRICE_TEXT,
  LICENSOR,
  PRIVACY_EMAIL,
  PURCHASE_RETENTION_YEARS,
  REFUND_DAYS,
  SITE_BASE,
  SITE_DOMAIN,
  SITE_ORIGIN,
  normalizeSiteBase,
} from './site-config.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLACEHOLDER = '/*REDIRECT_FN*/';
const CTA_BLOCK = /[ \t]*<!--EARLY_ACCESS_START-->[\s\S]*?<!--EARLY_ACCESS_END-->[ \t]*\r?\n?/g;
const PRICE_BLOCK = /[ \t]*<!--PRICE_START-->[\s\S]*?<!--PRICE_END-->[ \t]*\r?\n?/g;
const DESIGN_PARTNERS_BLOCK = /[ \t]*<!--DESIGN_PARTNERS_START-->[\s\S]*?<!--DESIGN_PARTNERS_END-->[ \t]*\r?\n?/g;
const DP_OPEN_BLOCK = /[ \t]*<!--DP_OPEN_START-->[\s\S]*?<!--DP_OPEN_END-->[ \t]*\r?\n?/g;
const DP_FULL_BLOCK = /[ \t]*<!--DP_FULL_START-->[\s\S]*?<!--DP_FULL_END-->[ \t]*\r?\n?/g;
// The same file build-css.mjs copies, as is, to dist/theme.css (the published `theme.css`).
const THEME_CSS = path.join(REPO_ROOT, 'packages', 'core', 'src', 'styles', 'tokens.css');
const FAVICON = path.join(REPO_ROOT, '.storybook', 'public', 'favicon.svg');

/**
 * The tokens of the published theme as plain CSS custom properties on `:root`. `theme.css` is Tailwind
 * syntax: a browser ignores `@theme static { … }`, so the declarations of that block are re-emitted
 * under `:root`. Nested at-rules inside the block (the keyframes) are not tokens and are dropped.
 */
export function themeTokensToRoot(themeCss) {
  const css = themeCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const start = css.indexOf('@theme static');
  if (start === -1) throw new Error('No "@theme static" block in the theme CSS.');
  let depth = 0;
  let chunk = '';
  const declarations = [];
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      depth++;
      chunk = '';
    } else if (ch === '}') {
      depth--;
      chunk = '';
      if (depth === 0) break;
    } else if (depth === 1) {
      if (ch === ';') {
        declarations.push(chunk.trim());
        chunk = '';
      } else chunk += ch;
    }
  }
  const tokens = declarations.filter((d) => d.startsWith('--'));
  if (tokens.length === 0) throw new Error('The "@theme static" block has no token.');
  return `:root {\n${tokens.map((d) => `  ${d.replace(/\s+/g, ' ')};`).join('\n')}\n}\n`;
}

/**
 * The landing's call-to-action: kept (with the URL written in) when `earlyAccessUrl` is set, removed
 * from the page altogether when it is empty. Never a link without a target.
 */
export function renderEarlyAccess(html, earlyAccessUrl) {
  if (!html.includes('<!--EARLY_ACCESS_START-->')) throw new Error('The page has no EARLY_ACCESS_START/END block.');
  if (earlyAccessUrl === '') return html.replace(CTA_BLOCK, '');
  let url;
  try {
    url = new URL(earlyAccessUrl);
  } catch {
    throw new Error(`EARLY_ACCESS_URL is not an absolute URL: ${earlyAccessUrl}`);
  }
  if (url.protocol !== 'https:') throw new Error('EARLY_ACCESS_URL must be an https:// URL.');
  const attr = url.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return html
    .replace(/<!--EARLY_ACCESS_(START|END)-->[ \t]*\r?\n?/g, '')
    .replaceAll('{{EARLY_ACCESS_URL}}', () => attr);
}

/**
 * The design partner section (ticket #697), on teams/ and in the privacy notice: removed altogether when
 * `url` is empty (no page then says "design partner"). With seats left, the OPEN blocks are kept (form link
 * written in); with 0 seats the FULL blocks are kept instead and no link to the form remains.
 */
export function renderDesignPartners(html, url, seats) {
  if (!html.includes('<!--DESIGN_PARTNERS_START-->'))
    throw new Error('The page has no DESIGN_PARTNERS_START/END block.');
  if (url === '') return html.replace(DESIGN_PARTNERS_BLOCK, '');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`DESIGN_PARTNER_URL is not an absolute URL: ${url}`);
  }
  if (parsed.protocol !== 'https:') throw new Error('DESIGN_PARTNER_URL must be an https:// URL.');
  if (!Number.isInteger(seats) || seats < 0)
    throw new Error(`DESIGN_PARTNER_SEATS must be a whole number >= 0: ${seats}`);
  const attr = parsed.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const seatsText = seats === 1 ? 'Up to 1 team' : `Up to ${seats} teams`;
  return html
    .replace(seats > 0 ? DP_FULL_BLOCK : DP_OPEN_BLOCK, '')
    .replace(/<!--(DESIGN_PARTNERS|DP_OPEN|DP_FULL)_(START|END)-->[ \t]*\r?\n?/g, '')
    .replaceAll('{{DESIGN_PARTNER_URL}}', () => attr)
    .replaceAll('{{DESIGN_PARTNER_SEATS_TEXT}}', () => seatsText);
}

/**
 * The indicative price of the Pro page: one constant, written in as plain text (HTML-escaped); an empty
 * constant removes the whole price block, so no figure and no currency stay on the page.
 */
export function renderPrice(html, priceText) {
  if (!html.includes('<!--PRICE_START-->')) throw new Error('The page has no PRICE_START/END block.');
  if (priceText.trim() === '') return html.replace(PRICE_BLOCK, '');
  const text = priceText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return html.replace(/<!--PRICE_(START|END)-->[ \t]*\r?\n?/g, '').replaceAll('{{EXPECTED_PRICE_TEXT}}', () => text);
}

/** The privacy contact written into the privacy page (HTML-escaped; an empty value is a build error). */
export function renderPrivacyEmail(html, email) {
  if (email.trim() === '') throw new Error('PRIVACY_EMAIL is empty.');
  const text = email.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return html.replaceAll('{{PRIVACY_EMAIL}}', () => text);
}

/**
 * The licensor's identification written into the license page (HTML-escaped). It never throws, so PR builds
 * stay green with a stand-in value: the deploy refuses an empty or placeholder one (--strict, see
 * scripts/check-site-config.mjs, which names the constant LICENSOR).
 */
export function renderLicensor(html, licensor) {
  const fields = { NAME: licensor.name, STATUS: licensor.status, COUNTRY: licensor.country, EMAIL: licensor.email };
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = html;
  for (const [key, value] of Object.entries(fields)) out = out.replaceAll(`{{LICENSOR_${key}}}`, () => esc(value));
  return out;
}

/**
 * The purchase figures written into the refund and privacy pages (ticket #692): the refund window and the
 * retention of the purchase data. Like the licensor it never throws, so a PR build shows the stand-in
 * value ('TBD') and the deploy refuses it (--strict, scripts/check-site-config.mjs names the constant).
 */
export function renderPurchaseTerms(html, { refundDays, retentionYears }) {
  return html
    .replaceAll('{{REFUND_DAYS}}', () => String(refundDays))
    .replaceAll('{{RETENTION_YEARS}}', () => String(retentionYears).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`));
}

/**
 * A built Storybook's manager page with the visit counter added at the end of its head (ticket #1028). Only
 * `index.html` gets it: one visit per opening, and the preview (`iframe.html`) is not a page of its own.
 */
export function withVisitCounter(html, file) {
  if (html.split('</head>').length !== 2) throw new Error(`${file}: expected one </head> to add count.js before.`);
  return html.replace('</head>', () => '<script src="../count.js" defer></script></head>');
}

/** Whether the command line asks for the deploy's strict mode (placeholder guard), see `assembleSite`. */
export function isStrictRun(argv) {
  return argv.slice(2).includes('--strict');
}

/** The source of `site-root/redirect.mjs` as plain script code: `export` stripped, ready to inline. */
export function redirectScriptSource(siteRootDir) {
  const source = readFileSync(path.join(siteRootDir, 'redirect.mjs'), 'utf8');
  return source.replace(/^export\s+/gm, '').trim();
}

/**
 * @param {object} [options]
 * @param {string} [options.storybookDir] the built Storybook (default `<repo>/storybook-static`)
 * @param {string | null} [options.proStorybookDir] the built Pro demo Storybook; when given it must exist
 *   (the CLI passes `<repo>/storybook-static-pro`). Omitted: `pro/` is created empty.
 * @param {string} [options.siteRootDir] the static root files (default `<repo>/site-root`)
 * @param {string} [options.outDir] where to write the site (default `<repo>/site`); emptied first
 * @param {string} [options.siteBase] path prefix, written into 404.html (default `SITE_BASE`)
 * @param {string} [options.siteOrigin] origin of the canonical and feed URLs (default `SITE_ORIGIN`)
 * @param {string} [options.articlesDir] the article sources (default `<siteRootDir>/articles`); none published = no section
 * @param {Date} [options.now] the build day: an article dated after it is not published yet (default: now)
 * @param {(message: string) => void} [options.log] where the build notes go (default `console.log`)
 * @param {string} [options.earlyAccessUrl] target of the landing's CTA; empty = no CTA (default `EARLY_ACCESS_URL`)
 * @param {string} [options.priceText] the indicative price shown on teams/; empty = no price block (default `EXPECTED_PRICE_TEXT`)
 * @param {string} [options.designPartnerUrl] design partner form; empty = no design partner section (default `DESIGN_PARTNER_URL`)
 * @param {number} [options.designPartnerSeats] seats offered; 0 = exhausted, the section points to the early access form (default `DESIGN_PARTNER_SEATS`)
 * @param {typeof LICENSOR} [options.licensor] who licenses Formrail Pro, written into license/ (default `LICENSOR`)
 * @param {number} [options.refundDays] the refund window written into refund/ (default `REFUND_DAYS`)
 * @param {string | number} [options.purchaseRetentionYears] retention of the purchase data written into privacy/ (default `PURCHASE_RETENTION_YEARS`)
 * @param {string} [options.privacyEmail] the controller's contact written into privacy/ (default `PRIVACY_EMAIL`)
 * @param {boolean} [options.strict] refuse to assemble while the form URL or the email is a placeholder (the
 *   deploy: `--strict` on the CLI, see scripts/check-site-config.mjs); PR builds leave it off
 * @param {string} [options.themeCssPath] the theme source whose tokens become `tokens.css`
 * @param {string} [options.faviconPath] the favicon copied to `favicon.svg`
 * @returns {string} outDir
 */
export function assembleSite({
  storybookDir = path.join(REPO_ROOT, 'storybook-static'),
  proStorybookDir = null,
  siteRootDir = path.join(REPO_ROOT, 'site-root'),
  outDir = path.join(REPO_ROOT, 'site'),
  siteBase = SITE_BASE,
  siteOrigin = SITE_ORIGIN,
  articlesDir = path.join(siteRootDir, 'articles'),
  now = new Date(),
  log = console.log,
  earlyAccessUrl = EARLY_ACCESS_URL,
  priceText = EXPECTED_PRICE_TEXT,
  privacyEmail = PRIVACY_EMAIL,
  licensor = LICENSOR,
  refundDays = REFUND_DAYS,
  purchaseRetentionYears = PURCHASE_RETENTION_YEARS,
  designPartnerUrl = DESIGN_PARTNER_URL,
  designPartnerSeats = DESIGN_PARTNER_SEATS,
  strict = false,
  themeCssPath = THEME_CSS,
  faviconPath = FAVICON,
} = {}) {
  siteBase = normalizeSiteBase(siteBase);
  if (strict) assertConfigPublishable({ earlyAccessUrl, privacyEmail, designPartnerUrl, licensor, purchaseRetentionYears });
  if (!existsSync(path.join(storybookDir, 'index.html'))) {
    throw new Error(`No built Storybook at ${storybookDir}: run \`npm run build-storybook\` first.`);
  }
  if (proStorybookDir !== null && !existsSync(path.join(proStorybookDir, 'index.html'))) {
    throw new Error(`No built Pro Storybook at ${proStorybookDir}: run \`npm run build-storybook:pro\` first.`);
  }
  // Everything that can fail is read or validated before the output folder is touched: after the
  // rmSync below nothing may throw for a missing/malformed source, or a failed run would leave
  // neither the previous (working) site nor a new one.
  const tokens = themeTokensToRoot(readFileSync(themeCssPath, 'utf8'));
  const managers = {};
  for (const [dir, source] of [['storybook', storybookDir], ['pro', proStorybookDir]]) {
    if (source !== null) managers[dir] = withVisitCounter(readFileSync(path.join(source, 'index.html'), 'utf8'), `${dir}/index.html`);
  }
  const landing = renderEarlyAccess(readFileSync(path.join(siteRootDir, 'index.html'), 'utf8'), earlyAccessUrl);
  const redirect = redirectScriptSource(siteRootDir);
  const pages = {};
  for (const file of ['index.html', 'iframe.html']) {
    const html = file === 'index.html' ? landing : readFileSync(path.join(siteRootDir, file), 'utf8');
    if (!html.includes(PLACEHOLDER)) throw new Error(`${file} has no ${PLACEHOLDER} placeholder.`);
    // A function replacer: `$` sequences in the code must not be read as replacement patterns.
    pages[file] = html.replace(PLACEHOLDER, () => redirect);
  }
  const teamsSource = readFileSync(path.join(siteRootDir, 'teams.html'), 'utf8');
  const teams = renderPrice(
    renderDesignPartners(renderEarlyAccess(teamsSource, earlyAccessUrl), designPartnerUrl, designPartnerSeats),
    priceText,
  );
  const privacySource = readFileSync(path.join(siteRootDir, 'privacy.html'), 'utf8');
  const terms = { refundDays, retentionYears: purchaseRetentionYears };
  const privacy = renderPurchaseTerms(
    renderPrivacyEmail(renderDesignPartners(privacySource, designPartnerUrl, designPartnerSeats), privacyEmail),
    terms,
  );
  const refund = renderPurchaseTerms(
    renderLicensor(readFileSync(path.join(siteRootDir, 'refund.html'), 'utf8'), licensor),
    terms,
  );
  const license = renderLicensor(readFileSync(path.join(siteRootDir, 'license.html'), 'utf8'), licensor);
  const notFound = readFileSync(path.join(siteRootDir, '404.html'), 'utf8').replaceAll('{{SITE_BASE}}', siteBase);
  // Articles (ticket #698): every source is parsed and every template filled before the output is touched.
  const { published, scheduled } = loadArticles(articlesDir, { now });
  for (const a of scheduled) log(`Article ${a.file} is dated ${a.date}, after the build day: not published yet.`);
  const hasArticles = published.length > 0;
  const articleFiles = hasArticles
    ? renderArticles(published, {
        indexTemplate: readFileSync(path.join(siteRootDir, 'articles.html'), 'utf8'),
        articleTemplate: readFileSync(path.join(siteRootDir, 'article.html'), 'utf8'),
        origin: siteOrigin,
        siteBase,
      })
    : {};
  for (const file of Object.keys(pages)) pages[file] = renderArticlesLinks(pages[file], hasArticles);
  const assets = ['landing.css', 'copy.js', 'count.js'].map((file) => path.join(siteRootDir, file));
  for (const asset of [...assets, faviconPath]) {
    if (!existsSync(asset)) throw new Error(`Missing site asset (favicon/landing file): ${asset}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  cpSync(storybookDir, path.join(outDir, 'storybook'), { recursive: true });
  if (proStorybookDir === null) mkdirSync(path.join(outDir, 'pro'));
  else cpSync(proStorybookDir, path.join(outDir, 'pro'), { recursive: true });
  for (const [dir, html] of Object.entries(managers)) writeFileSync(path.join(outDir, dir, 'index.html'), html);
  writeFileSync(path.join(outDir, '.nojekyll'), '');
  writeFileSync(path.join(outDir, 'CNAME'), `${SITE_DOMAIN}\n`);
  writeFileSync(path.join(outDir, 'tokens.css'), tokens);
  for (const asset of assets) cpSync(asset, path.join(outDir, path.basename(asset)));
  cpSync(faviconPath, path.join(outDir, 'favicon.svg'));
  for (const [file, html] of Object.entries(pages)) writeFileSync(path.join(outDir, file), html);
  for (const [dir, html] of [
    ['teams', renderArticlesLinks(teams, hasArticles)],
    ['privacy', renderArticlesLinks(privacy, hasArticles)],
    ['license', renderArticlesLinks(license, hasArticles)],
    ['refund', renderArticlesLinks(refund, hasArticles)],
  ]) {
    mkdirSync(path.join(outDir, dir));
    writeFileSync(path.join(outDir, dir, 'index.html'), html);
  }
  for (const [file, content] of Object.entries(articleFiles)) {
    mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true });
    writeFileSync(path.join(outDir, file), content);
  }
  writeFileSync(path.join(outDir, '404.html'), notFound);
  return outDir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const strict = isStrictRun(process.argv);
  console.log(
    `Assembled the site in ${assembleSite({ proStorybookDir: path.join(REPO_ROOT, 'storybook-static-pro'), strict })}`,
  );
}
