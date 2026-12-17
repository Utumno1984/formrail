import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveRedirect } from '../site-root/redirect.mjs';
import { assembleSite, themeTokensToRoot } from './assemble-site.mjs';
import { EARLY_ACCESS_URL } from './site-config.mjs';

const O = 'https://utumno1984.github.io';
const B = `${O}/formrail/`;
const D = 'https://formrail.dev';
// What the assembler adds to the manager page of each Storybook (ticket #1028).
const COUNTER = '<script src="../count.js" defer></script>';

describe('resolveRedirect', () => {
  const cases = [
    ['deep link to a docs page', `${B}?path=/docs/introduction--docs`, 'index', `${B}storybook/?path=/docs/introduction--docs`],
    [
      'deep link with globals and hash',
      `${B}?path=/docs/a--docs&globals=theme:dark#anchor`,
      'index',
      `${B}storybook/?path=/docs/a--docs&globals=theme:dark#anchor`,
    ],
    ['path and hash together', `${B}?path=/story/a--b#x`, 'index', `${B}storybook/?path=/story/a--b#x`],
    ['index.html spelled out', `${B}index.html?path=/docs/a--docs`, 'index', `${B}storybook/?path=/docs/a--docs`],
    ['id / viewMode / args only', `${B}?id=a--b&viewMode=story&args=x:1`, 'index', `${B}storybook/?id=a--b&viewMode=story&args=x:1`],
    [
      'foreign and Storybook parameters together are all forwarded',
      `${B}?utm_source=x&path=/docs/a--docs`,
      'index',
      `${B}storybook/?utm_source=x&path=/docs/a--docs`,
    ],
    ['iframe link', `${B}iframe.html?id=x&viewMode=story`, 'iframe', `${B}storybook/iframe.html?id=x&viewMode=story`],
    ['iframe link with hash', `${B}iframe.html?id=x&viewMode=docs#h`, 'iframe', `${B}storybook/iframe.html?id=x&viewMode=docs#h`],
    ['bare iframe.html', `${B}iframe.html`, 'iframe', `${B}storybook/iframe.html`],
    ['bare iframe.html with foreign parameters', `${B}iframe.html?utm_source=x`, 'iframe', `${B}storybook/iframe.html?utm_source=x`],
    ['host without a prefix (custom domain)', `${O}/?path=/docs/a--docs`, 'index', `${O}/storybook/?path=/docs/a--docs`],
    ['formrail.dev root', `${D}/?path=/docs/a--docs`, 'index', `${D}/storybook/?path=/docs/a--docs`],
    ['formrail.dev with the legacy /formrail/ prefix', `${D}/formrail/?path=/docs/a--docs`, 'index', `${D}/formrail/storybook/?path=/docs/a--docs`],
    ['formrail.dev iframe without prefix', `${D}/iframe.html?id=x&viewMode=story`, 'iframe', `${D}/storybook/iframe.html?id=x&viewMode=story`],
    [
      'encoded characters are not re-encoded',
      `${B}?path=/story/a--b&args=label:Caf%C3%A9`,
      'index',
      `${B}storybook/?path=/story/a--b&args=label:Caf%C3%A9`,
    ],
  ];
  it.each(cases)('%s', (_name, from, page, to) => {
    expect(resolveRedirect(from, page)).toBe(to);
  });

  // Ticket #382: the root is the landing page now, not a redirector.
  it.each([
    ['bare root', B],
    ['index.html spelled out', `${B}index.html`],
    ['only a hash', `${B}#top`],
    ['the Pro anchor', `${B}#pro`],
    ['the Pro page for teams (ticket #490)', `${B}teams/`],
    ['the Pro page for teams with foreign parameters', `${B}teams/?utm_source=x#license`],
    ['the privacy page', `${B}privacy/`],
    ['the license terms page (ticket #691)', `${B}license/`],
    ['the license terms page without the trailing slash', `${B}license`],
    ['foreign parameters', `${B}?utm_source=x`],
    ['custom domain without a prefix', `${O}/`],
    ['formrail.dev root', `${D}/`],
    ['formrail.dev Pro page', `${D}/teams/`],
  ])('%s stays on the landing', (_name, href) => {
    expect(resolveRedirect(href, 'index')).toBeNull();
  });

  it('never redirects a URL that is already under storybook/ (no double prefix, no loop)', () => {
    expect(resolveRedirect(`${D}/storybook/?path=/docs/a--docs`, 'index')).toBeNull();
    expect(resolveRedirect(`${D}/formrail/storybook/?path=/docs/a--docs`, 'index')).toBeNull();
    expect(resolveRedirect(`${B}storybook/?path=/docs/a--docs`, 'index')).toBeNull();
    expect(resolveRedirect(`${B}storybook/index.html?path=/docs/a--docs`, 'index')).toBeNull();
    expect(resolveRedirect(`${B}storybook/iframe.html?id=x&viewMode=story`, 'iframe')).toBeNull();
  });

  it('is idempotent: following the result again does not redirect', () => {
    for (const [, from, page] of cases) {
      const once = resolveRedirect(from, page);
      expect(resolveRedirect(once, page)).toBeNull();
    }
  });
});

describe('assembleSite', () => {
  const dirs = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function setup() {
    const tmp = mkdtempSync(path.join(tmpdir(), 'assemble-site-'));
    dirs.push(tmp);
    const storybookDir = path.join(tmp, 'storybook-static');
    mkdirSync(path.join(storybookDir, 'assets'), { recursive: true });
    writeFileSync(path.join(storybookDir, 'index.html'), '<head><!-- manager --></head>');
    writeFileSync(path.join(storybookDir, 'iframe.html'), '<!-- preview -->');
    writeFileSync(path.join(storybookDir, 'assets', '_x.js'), 'x');
    return { tmp, storybookDir, outDir: path.join(tmp, 'site') };
  }

  it('builds the structure: root files, storybook/, 404.html, CNAME, .nojekyll, empty pro/', () => {
    const { storybookDir, outDir } = setup();
    assembleSite({ storybookDir, outDir });
    expect(readdirSync(outDir).sort()).toEqual([
      '.nojekyll',
      '404.html',
      'CNAME',
      'articles',
      'copy.js',
      'count.js',
      'favicon.svg',
      'iframe.html',
      'index.html',
      'landing.css',
      'license',
      'privacy',
      'pro',
      'refund',
      'storybook',
      'teams',
      'tokens.css',
    ]);
    expect(readFileSync(path.join(outDir, 'storybook', 'index.html'), 'utf8')).toBe(`<head><!-- manager -->${COUNTER}</head>`);
    expect(existsSync(path.join(outDir, 'storybook', 'assets', '_x.js'))).toBe(true);
    expect(readdirSync(path.join(outDir, 'pro'))).toEqual([]);
    expect(readFileSync(path.join(outDir, '.nojekyll'), 'utf8')).toBe('');
  });

  it('iframe.html is the redirect; index.html is the landing and carries the same redirect for old links', () => {
    const { storybookDir, outDir } = setup();
    assembleSite({ storybookDir, outDir });
    for (const file of ['index.html', 'iframe.html']) {
      const html = readFileSync(path.join(outDir, file), 'utf8');
      expect(html).not.toContain('<!-- manager -->');
      expect(html).not.toContain('/*REDIRECT_FN*/');
      expect(html).not.toMatch(/^export /m);
      expect(html).toContain('location.replace');
      expect(html).not.toContain('location.assign');
    }
    const iframe = readFileSync(path.join(outDir, 'iframe.html'), 'utf8');
    expect(iframe).toContain('<noscript>');
    expect(iframe).toContain('href="storybook/iframe.html"');
    expect(iframe).not.toMatch(/<script[^>]*\ssrc=/);
    const landing = readFileSync(path.join(outDir, 'index.html'), 'utf8');
    expect(landing).toContain('<h1');
    // The only external scripts of the landing are its own: the optional copy button and the visit counter.
    expect([...landing.matchAll(/<script[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1])).toEqual(['copy.js', 'count.js']);
  });

  it('the inlined script behaves like the tested function (runs it with a fake location)', () => {
    const { storybookDir, outDir } = setup();
    assembleSite({ storybookDir, outDir });
    const run = (file, href) => {
      const html = readFileSync(path.join(outDir, file), 'utf8');
      const code = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
      const replaced = [];
      vm.runInNewContext(code, {
        URL,
        location: { href, replace: (u) => replaced.push(u) },
      });
      return replaced;
    };
    expect(run('index.html', `${B}?path=/docs/a--docs#h`)).toEqual([`${B}storybook/?path=/docs/a--docs#h`]);
    expect(run('index.html', B)).toEqual([]);
    expect(run('index.html', `${B}#pro`)).toEqual([]);
    expect(run('iframe.html', `${B}iframe.html?id=x&viewMode=story`)).toEqual([`${B}storybook/iframe.html?id=x&viewMode=story`]);
  });

  // The invariant: everything that can fail is read/validated before the previous output is touched.
  describe.each([['redirect.mjs'], ['landing.css'], ['copy.js'], ['count.js'], ['404.html'], ['iframe.html'], ['teams.html'], ['privacy.html'], ['license.html'], ['refund.html']])(
    'missing site-root/%s',
    (missing) => {
      it('fails before outDir is touched (the previous site stays intact)', () => {
        const { tmp, storybookDir, outDir } = setup();
        const siteRootDir = path.join(tmp, 'site-root');
        cpSync(path.join(import.meta.dirname, '..', 'site-root'), siteRootDir, {
          recursive: true,
        });
        rmSync(path.join(siteRootDir, missing));
        mkdirSync(outDir);
        writeFileSync(path.join(outDir, 'previous.txt'), 'published');
        expect(() => assembleSite({ storybookDir, siteRootDir, outDir })).toThrow();
        expect(readFileSync(path.join(outDir, 'previous.txt'), 'utf8')).toBe('published');
      });
    },
  );

  it('a missing favicon fails before outDir is touched', () => {
    const { tmp, storybookDir, outDir } = setup();
    mkdirSync(outDir);
    writeFileSync(path.join(outDir, 'previous.txt'), 'published');
    expect(() =>
      assembleSite({
        storybookDir,
        outDir,
        faviconPath: path.join(tmp, 'nope.svg'),
      }),
    ).toThrow(/favicon/i);
    expect(readFileSync(path.join(outDir, 'previous.txt'), 'utf8')).toBe('published');
  });

  it('404.html has no script and links to the Storybook with the prefix', () => {
    const { storybookDir, outDir } = setup();
    assembleSite({ storybookDir, outDir, siteBase: '/some-repo/' });
    const html = readFileSync(path.join(outDir, '404.html'), 'utf8');
    expect(html).not.toContain('<script');
    expect(html).toContain('href="/some-repo/storybook/"');
    expect(html).not.toContain('{{SITE_BASE}}');
  });

  // Ticket #667: the site is served from the root of formrail.dev.
  describe('base path `/` (custom domain)', () => {
    it('writes a CNAME with the domain and keeps the 404 links at the root', () => {
      const { storybookDir, outDir } = setup();
      assembleSite({ storybookDir, outDir });
      expect(readFileSync(path.join(outDir, 'CNAME'), 'utf8')).toBe('formrail.dev\n');
      const html = readFileSync(path.join(outDir, '404.html'), 'utf8');
      expect(html).toContain('href="/storybook/"');
      expect(html).toContain('href="/privacy/"');
      expect(html).toContain('href="/license/"');
      expect(html).toContain('href="/refund/"');
      expect(html).not.toContain('/formrail/');
    });

    it('no static page carries the legacy /formrail/ prefix or github.io', () => {
      const { storybookDir, outDir } = setup();
      assembleSite({ storybookDir, outDir });
      for (const file of ['index.html', 'iframe.html', '404.html', 'teams/index.html', 'privacy/index.html', 'license/index.html', 'refund/index.html', 'landing.css', 'copy.js']) {
        const text = readFileSync(path.join(outDir, file), 'utf8');
        expect(text, file).not.toMatch(/["'(=\s]\/formrail\//);
        expect(text, file).not.toContain('github.io');
      }
    });

    it('internal links and assets of the static pages are never prefixed', () => {
      const { storybookDir, outDir } = setup();
      assembleSite({ storybookDir, outDir });
      for (const file of ['index.html', 'teams/index.html', 'privacy/index.html', 'license/index.html', 'refund/index.html']) {
        const html = readFileSync(path.join(outDir, file), 'utf8');
        const targets = [...html.matchAll(/(?:href|src)="([^"#]*)"/g)].map((m) => m[1]).filter((t) => t && !/^(https?:|mailto:)/.test(t));
        expect(targets.length, file).toBeGreaterThan(0);
        for (const target of targets) expect(target.startsWith('/formrail/'), `${file}: ${target}`).toBe(false);
      }
    });

    it('an invalid base fails with a clear message before outDir is touched', () => {
      const { storybookDir, outDir } = setup();
      mkdirSync(outDir);
      writeFileSync(path.join(outDir, 'previous.txt'), 'published');
      for (const bad of ['', 'formrail', '/formrail', 'formrail/', '//', '/a//b/', '/../']) {
        expect(() => assembleSite({ storybookDir, outDir, siteBase: bad }), bad).toThrow(/SITE_BASE/);
      }
      expect(readFileSync(path.join(outDir, 'previous.txt'), 'utf8')).toBe('published');
    });
  });

  it('replaces a stale output folder instead of merging into it', () => {
    const { storybookDir, outDir } = setup();
    mkdirSync(outDir);
    writeFileSync(path.join(outDir, 'stale.txt'), 'old');
    assembleSite({ storybookDir, outDir });
    expect(existsSync(path.join(outDir, 'stale.txt'))).toBe(false);
  });

  it('copies the Pro demo build into pro/ and leaves the Free one untouched', () => {
    const { tmp, storybookDir, outDir } = setup();
    const proDir = path.join(tmp, 'storybook-static-pro');
    mkdirSync(path.join(proDir, 'assets'), { recursive: true });
    writeFileSync(path.join(proDir, 'index.html'), '<head><!-- pro manager --></head>');
    writeFileSync(path.join(proDir, 'assets', '_p.js'), 'p');
    assembleSite({ storybookDir, proStorybookDir: proDir, outDir });
    expect(readFileSync(path.join(outDir, 'pro', 'index.html'), 'utf8')).toBe(`<head><!-- pro manager -->${COUNTER}</head>`);
    expect(existsSync(path.join(outDir, 'pro', 'assets', '_p.js'))).toBe(true);
    expect(readFileSync(path.join(outDir, 'storybook', 'index.html'), 'utf8')).toBe(`<head><!-- manager -->${COUNTER}</head>`);
    expect(existsSync(path.join(outDir, 'storybook', 'assets', '_p.js'))).toBe(false);
  });

  // Ticket #1028: one visit per opening of a Storybook, so the manager page gets the counter and the preview does not.
  describe('the visit counter in the two Storybooks', () => {
    function setupBoth() {
      const { tmp, storybookDir, outDir } = setup();
      const proStorybookDir = path.join(tmp, 'storybook-static-pro');
      cpSync(storybookDir, proStorybookDir, { recursive: true });
      return { storybookDir, proStorybookDir, outDir };
    }

    it('is added to index.html only: iframe.html stays as it was built, and so do the build folders', () => {
      const { storybookDir, proStorybookDir, outDir } = setupBoth();
      assembleSite({ storybookDir, proStorybookDir, outDir });
      for (const [dir, source] of [['storybook', storybookDir], ['pro', proStorybookDir]]) {
        const read = (file) => readFileSync(path.join(outDir, dir, file), 'utf8');
        expect(read('index.html'), dir).toBe(`<head><!-- manager -->${COUNTER}</head>`);
        expect(read('iframe.html'), dir).toBe('<!-- preview -->');
        expect(readFileSync(path.join(source, 'index.html'), 'utf8'), dir).not.toContain('count.js');
      }
    });

    it.each([
      ['storybook', 'no </head>', '<!-- manager -->'],
      ['storybook', 'two </head>', '<head></head><script>"</head>"</script>'],
      ['pro', 'no </head>', '<!-- manager -->'],
      ['pro', 'two </head>', '<head></head><script>"</head>"</script>'],
    ])('%s/index.html with %s: the assembly fails before outDir is touched', (dir, _name, html) => {
      const { storybookDir, proStorybookDir, outDir } = setupBoth();
      writeFileSync(path.join(dir === 'pro' ? proStorybookDir : storybookDir, 'index.html'), html);
      mkdirSync(outDir);
      writeFileSync(path.join(outDir, 'previous.txt'), 'published');
      expect(() => assembleSite({ storybookDir, proStorybookDir, outDir })).toThrow(`${dir}/index.html: expected one </head>`);
      expect(readFileSync(path.join(outDir, 'previous.txt'), 'utf8')).toBe('published');
    });
  });

  it('fails loudly when the Pro demo build was requested but not built', () => {
    const { tmp, storybookDir, outDir } = setup();
    expect(() =>
      assembleSite({
        storybookDir,
        proStorybookDir: path.join(tmp, 'missing'),
        outDir,
      }),
    ).toThrow(/build-storybook:pro/);
    expect(existsSync(outDir)).toBe(false);
  });

  it('fails loudly when the Storybook was not built', () => {
    const { tmp, outDir } = setup();
    expect(() => assembleSite({ storybookDir: path.join(tmp, 'missing'), outDir })).toThrow(/build-storybook/);
    expect(existsSync(outDir)).toBe(false);
  });
});

describe('landing: early access call-to-action (ticket #382)', () => {
  const dirs = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function build(options) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'assemble-landing-'));
    dirs.push(tmp);
    const storybookDir = path.join(tmp, 'storybook-static');
    mkdirSync(storybookDir);
    writeFileSync(path.join(storybookDir, 'index.html'), '<head><!-- manager --></head>');
    const outDir = path.join(tmp, 'site');
    assembleSite({ storybookDir, outDir, ...options });
    return readFileSync(path.join(outDir, 'index.html'), 'utf8');
  }

  it('the default build carries the CTA pointing at the committed form URL', () => {
    const html = build();
    expect(html).toContain(`href="${EARLY_ACCESS_URL}"`);
    expect(html).toContain('rel="noopener"');
    expect(html).toContain('Request early access');
    expect(html).toContain('see the privacy note in the form');
    expect(html).toContain('href="privacy/"');
  });

  it('with an empty URL the CTA is not in the page at all', () => {
    for (const html of [build({ earlyAccessUrl: '' })]) {
      expect(html).not.toContain('Request early access');
      expect(html).not.toContain('EARLY_ACCESS');
      expect(html).not.toContain('{{');
      expect(html).not.toMatch(/href="#?"/);
      expect(html).toContain('id="pro"');
    }
  });

  it('with a URL the CTA is a rel=noopener link to exactly that URL, markers removed', () => {
    const html = build({ earlyAccessUrl: 'https://tally.so/r/abc123?a=1&b=2' });
    expect(html).toContain('href="https://tally.so/r/abc123?a=1&amp;b=2"');
    expect(html).toContain('rel="noopener"');
    expect(html).toContain('Request early access');
    expect(html).toContain('Opens an external form');
    expect(html).not.toContain('EARLY_ACCESS');
    expect(html).not.toContain('{{');
  });

  it.each(['not a url', 'http://tally.so/r/x', 'javascript:alert(1)', '#'])('rejects %s', (bad) => {
    expect(() => build({ earlyAccessUrl: bad })).toThrow(/EARLY_ACCESS_URL/);
  });
});

describe('themeTokensToRoot', () => {
  it('re-emits the declarations of @theme static under :root, drops comments, keyframes and other blocks', () => {
    const css = `@custom-variant x { &:hover { @slot; } }
@theme static {
  /* a comment; with a semicolon */
  --color-rop-text: #111;
  --font-rop-sans: system-ui, 'Segoe UI', sans-serif;
  @keyframes spin { to { rotate: 360deg; } }
  --radius-rop-sm: 0.25rem;
}
@theme reference { --color-rop-hover: red; }`;
    expect(themeTokensToRoot(css)).toBe(
      ":root {\n  --color-rop-text: #111;\n  --font-rop-sans: system-ui, 'Segoe UI', sans-serif;\n  --radius-rop-sm: 0.25rem;\n}\n",
    );
  });

  it('throws when there is no @theme static block', () => {
    expect(() => themeTokensToRoot('body { color: red }')).toThrow(/@theme static/);
  });

  it('on the real theme: every token the landing stylesheet uses is declared', () => {
    const root = themeTokensToRoot(readFileSync(new URL('../packages/core/src/styles/tokens.css', import.meta.url), 'utf8'));
    const landing = readFileSync(new URL('../site-root/landing.css', import.meta.url), 'utf8');
    // Layout measures the landing declares itself (e.g. `--site-cards-gap`, #586) are not theme tokens.
    const own = new Set([...landing.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]));
    const used = new Set(landing.match(/var\((--[a-z0-9-]+)\)/g)?.map((m) => m.slice(4, -1)));
    expect(used.size).toBeGreaterThan(10);
    for (const name of used) if (!own.has(name)) expect(root, name).toContain(`  ${name}:`);
    expect(root).not.toContain('@keyframes');
  });
});
