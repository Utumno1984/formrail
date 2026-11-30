// Ticket #755: `docs/design-principles.md` is the UX/UI standard of the project. This guards its structure (the
// fixed sections, the ten principles with their level and seven subsections, the precedence), the references it
// makes (every relative link, anchor and backticked repository path resolves, no `file:line`), and the links to it
// from the contributor guide, the agent definitions and the spec, which must point to it without copying it. The
// wording itself is reviewed in code review.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOC_PATH = 'docs/design-principles.md';
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const exists = (path) => existsSync(resolve(ROOT, path));

const CONSTRAINT = 'constraint (non-negotiable)';
const DEFAULT = 'default (a deviation needs a written rationale in the ticket)';
const PATTERN = 'pattern (offered by the library, not imposed)';

/** The ten principles: exact heading and level (maintainer decision, 2026-11-28). */
export const PRINCIPLES = [
  { heading: '## 1. Spatial stability', level: DEFAULT },
  { heading: '## 2. Adaptive density and control hierarchy', level: PATTERN },
  { heading: '## 3. Overflow and truncation affordance', level: DEFAULT },
  { heading: '## 4. Off-screen state visibility', level: DEFAULT },
  { heading: '## 5. Fast reversibility instead of blocking modals', level: PATTERN },
  { heading: '## 6. Mouse, keyboard and touch parity', level: CONSTRAINT },
  { heading: '## 7. Progressive disclosure', level: DEFAULT },
  { heading: '## 8. Contextual actions and action hierarchy', level: DEFAULT },
  { heading: '## 9. Multi-step flows (few choices per step)', level: PATTERN },
  { heading: '## 10. Mobile: selection, input and overlays', level: `${CONSTRAINT} below 768 px of viewport width` },
];

/** The whole-line `##` headings the document must have, in this order. Other headings may sit between them. */
export const REQUIRED_HEADINGS = [
  '## How to use this document',
  '## Levels',
  ...PRINCIPLES.map((p) => p.heading),
  '## Precedence when principles conflict',
];

/** The subsections of every principle, in this order, after its `**Level:**` line. */
export const SUBSECTIONS = [
  '### Statement',
  '### Why',
  '### Mandatory rules',
  '### How to verify',
  '### Allowed exceptions',
  '### Already implemented in',
  '### Related rules',
];

/** The cases the precedence section must resolve. */
export const PRECEDENCE_CASES = ['1 vs 2', '1 vs 6', '3 vs 2', '4 vs 1', '5 vs 6', '7 vs 4'];

/** The five mandatory mobile rules of principle 10, as numbered bold leads. */
export const MOBILE_RULES = [
  '1. **Adaptive overlay.**',
  '2. **Keyboard-safe viewport.**',
  '3. **Contextual keyboard and no iOS zoom.**',
  '4. **Thumb zone, touch targets and scroll isolation.**',
  '5. **Immediate feedback in the drawer.**',
];

/** Vocabulary of a review finding (`Severity` · `Area` · `Context`). */
export const FINDING_VOCABULARY = [
  '`blocking`',
  '`improvement`',
  '`cosmetic`',
  '`progressive-disclosure`',
  '`contextual-actions`',
  '`hick-law`',
  '`layout-density`',
  '`affordance-hierarchy`',
  '`accessibility`',
];

/**
 * Wording an outward-facing document does not use: internal process roles, round or rejection counters, tool and
 * model names, and personal names. Personal names are already public in this repository (LICENSE, package.json),
 * so they are listed as they are; URLs are ignored, so links to the repository on GitHub stay allowed.
 */
const INTERNAL_WORDS = [
  /\bplanner\b/i,
  /\btester\b/i,
  /\bdeveloper\b/i,
  /\breviewer\b/i,
  /\badversarial\b/i,
  /\bcoordinating session\b/i,
  /\borchestrat/i,
  /\bwe decided\b/i,
  /\bin the session\b/i,
  /\brejections?\b/i,
  /\brejected (?:once|twice)\b/i,
  /\bround \d+\b/i,
  /\b(?:first|second|third|last) round\b/i,
  /\bclaude\b(?!\.md)/i,
  /\b(?:opus|sonnet|haiku|gpt(?:-\d[\w.-]*)?|gemini|llama|mistral|copilot|chatgpt)\b/i,
  /\b(?:daniele|ingusci|utumno1984)\b/i,
];

/**
 * SHA-256 of names that must never appear in this public repository, not even in this test (lowercase; a
 * hyphenated name also matches two consecutive words, so "a b" is caught as "a-b").
 */
export const PRIVATE_NAME_HASHES = [
  '85a865532832d89c4946369480ea8121b51c5268071a5ce48ad417b3c548ea2e',
  '24097085d2294b47aa69528f1c98be25f614738e452e5725165ccbd5a7d2e00b',
];

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** `markdown` without its URLs, so that the address of the repository is not read as a name. */
const withoutUrls = (markdown) => markdown.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s)>\]]+/gi, ' ');

/** The single words and the pairs of consecutive words (joined by `-`) of `text`, in lowercase. */
const wordsOf = (text) => {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
  return [...words, ...words.slice(1).map((word, i) => `${words[i]}-${word}`)];
};

// ---------------------------------------------------------------------------------------------------------------
// Markdown helpers

/** The lines of `markdown` outside fenced code blocks, with their trailing spaces removed. */
const proseLines = (markdown) => {
  let fenced = false;
  return markdown.split(/\r?\n/).map((raw) => {
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return '';
    }
    return fenced ? '' : line;
  });
};

/** The anchor GitHub generates for a heading text (the rule of `github-slugger`, after the inline markup is dropped). */
export const slugify = (text) =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');

/** Every anchor of `markdown`, with the `-1`, `-2` suffixes GitHub adds to repeated headings. */
export const anchorsOf = (markdown) => {
  const seen = new Map();
  const anchors = new Set();
  for (const line of proseLines(markdown)) {
    const match = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (!match) continue;
    const base = slugify(match[1]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
};

/** The text between the whole-line `heading` and the next heading of the same or a higher level ('' when absent). */
export const sectionOf = (markdown, heading) => {
  const lines = proseLines(markdown);
  const start = lines.indexOf(heading);
  if (start === -1) return '';
  const depth = /^#+/.exec(heading)[0].length;
  const end = lines.findIndex((line, i) => i > start && new RegExp(`^#{1,${depth}}\\s`).test(line));
  return markdown
    .split(/\r?\n/)
    .slice(start + 1, end === -1 ? undefined : end)
    .join('\n');
};

/** Whether `text` holds something other than blank lines. */
const hasContent = (text) => text.trim().length > 0;

/** Collapses every run of whitespace, so wrapped prose can be compared. */
const flat = (text) => text.replace(/\s+/g, ' ').trim();

/** The first sentence of a paragraph (up to the first `.`, `!` or `?` followed by a space or the end). */
export const firstSentence = (text) => {
  const prose = flat(text);
  const match = /^(.+?[.!?])(\s|$)/.exec(prose);
  return match ? match[1] : prose;
};

// ---------------------------------------------------------------------------------------------------------------
// Checks: each returns the list of problems, empty when the document is right.

/** The required headings missing from `markdown`, then those out of order. */
export const checkHeadings = (markdown) => {
  const lines = proseLines(markdown);
  const problems = REQUIRED_HEADINGS.filter((heading) => !lines.includes(heading)).map(
    (heading) => `missing heading "${heading}"`,
  );
  const present = REQUIRED_HEADINGS.filter((heading) => lines.includes(heading));
  present.forEach((heading, i) => {
    if (i > 0 && lines.indexOf(heading) < lines.indexOf(present[i - 1])) {
      problems.push(`heading "${heading}" comes before "${present[i - 1]}"`);
    }
  });
  return problems;
};

/** Every principle: its `**Level:**` line first, then the seven subsections in order, none of them empty. */
export const checkPrinciples = (markdown, { fileExists = exists } = {}) => {
  const problems = [];
  for (const { heading, level } of PRINCIPLES) {
    const name = `principle "${heading.slice(3)}"`;
    const section = sectionOf(markdown, heading);
    if (!hasContent(section)) {
      problems.push(`${name}: the section is missing or empty`);
      continue;
    }
    const lines = section.split(/\r?\n/);
    const firstLine = lines.find((line) => line.trim() !== '')?.trimEnd();
    if (firstLine !== `**Level:** ${level}`) {
      problems.push(`${name}: the first line must be "**Level:** ${level}", found "${firstLine}"`);
    }
    let previous = -1;
    for (const subsection of SUBSECTIONS) {
      const at = lines.findIndex((line) => line.trimEnd() === subsection);
      if (at === -1) {
        problems.push(`${name}: missing subsection "${subsection}"`);
        continue;
      }
      if (at < previous) problems.push(`${name}: subsection "${subsection}" is out of order`);
      previous = at;
      if (!hasContent(sectionOf(section, subsection))) problems.push(`${name}: subsection "${subsection}" is empty`);
    }
    const verify = sectionOf(section, '### How to verify');
    const tests = [...verify.matchAll(/`((?:e2e\/[^`\s]+\.spec\.ts)|(?:packages\/[^`\s]+\.test\.tsx?))`/g)].map((m) => m[1]);
    if (hasContent(verify) && !tests.some((path) => fileExists(path))) {
      problems.push(`${name}: "### How to verify" cites no existing test file (an e2e/*.spec.ts or a packages/**/*.test.ts(x))`);
    }
  }
  return problems;
};

/** The levels are defined, the precedence is stated with its same-level rule and its typical cases. */
export const checkLevelsAndPrecedence = (markdown) => {
  const problems = [];
  const levels = sectionOf(markdown, '## Levels');
  for (const level of [CONSTRAINT, DEFAULT, PATTERN]) {
    if (!levels.includes(level)) problems.push(`"## Levels" does not define "${level}"`);
  }
  const precedence = flat(sectionOf(markdown, '## Precedence when principles conflict'));
  if (!precedence.includes('`6 > (1, 3, 4, 7, 8) > (2, 5, 9)`')) {
    problems.push('the precedence section does not state `6 > (1, 3, 4, 7, 8) > (2, 5, 9)`');
  }
  if (!precedence.includes('`(6, 10) > (1, 3, 4, 7, 8) > (2, 5, 9)`')) {
    problems.push('the precedence section does not rank principle 10 with principle 6 below 768 px');
  }
  if (!/same level is resolved in the ticket with a written rationale/.test(precedence)) {
    problems.push('the precedence section does not say how a conflict between principles of the same level is resolved');
  }
  for (const pair of PRECEDENCE_CASES) {
    if (!precedence.includes(`**${pair}:`)) problems.push(`the precedence section does not resolve the case "${pair}"`);
  }
  return problems;
};

/** Principle 10 states the five mobile rules; the finding classification has its whole vocabulary. */
export const checkMobileAndFindings = (markdown) => {
  const problems = [];
  const rules = sectionOf(sectionOf(markdown, PRINCIPLES[9].heading), '### Mandatory rules');
  for (const rule of MOBILE_RULES) {
    if (!rules.split(/\r?\n/).some((line) => line.startsWith(rule))) {
      problems.push(`principle 10: mandatory rule "${rule}" is missing`);
    }
  }
  const findings = sectionOf(markdown, '## Classifying review findings');
  if (!hasContent(findings)) problems.push('missing section "## Classifying review findings"');
  for (const word of FINDING_VOCABULARY) {
    if (hasContent(findings) && !findings.includes(word)) problems.push(`the finding classification does not name ${word}`);
  }
  return problems;
};

/**
 * Every relative link, anchor and backticked repository path of the file at `path` resolves. A link to another
 * Markdown file with an anchor is checked against the headings of that file. Line references are refused.
 */
export const checkReferences = (markdown, path, { fileExists = exists, readFile = read } = {}) => {
  const problems = [];
  const prose = proseLines(markdown).join('\n');
  const ownAnchors = anchorsOf(markdown);
  for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // https:, mailto:
    const [file, anchor] = target.split('#');
    if (file === '') {
      if (!ownAnchors.has(anchor)) problems.push(`link "${target}": no heading of the document has this anchor`);
      continue;
    }
    const resolved = posix.normalize(posix.join(posix.dirname(path), file));
    if (resolved.startsWith('..') || !fileExists(resolved)) {
      problems.push(`link "${target}": "${resolved}" does not exist`);
      continue;
    }
    if (anchor !== undefined && resolved.endsWith('.md') && !anchorsOf(readFile(resolved)).has(anchor)) {
      problems.push(`link "${target}": "${resolved}" has no heading with the anchor "#${anchor}"`);
    }
  }
  for (const [, repoPath] of prose.matchAll(/`((?:packages|e2e|docs|scripts)\/[^`\s]*)`/g)) {
    if (!fileExists(repoPath)) problems.push(`path \`${repoPath}\` does not exist in the repository`);
  }
  for (const [reference] of prose.matchAll(/[\w./-]+\.(?:tsx?|mjs|js|css|md):\d+/g)) {
    problems.push(`"${reference}" cites a line number: cite the file and the exported name instead`);
  }
  return problems;
};

/** No internal process role, counter, tool, model or personal name, and no private name (compared by hash). */
export const checkLanguage = (markdown, hashes = PRIVATE_NAME_HASHES) => {
  const text = withoutUrls(markdown);
  const problems = INTERNAL_WORDS.filter((word) => word.test(text)).map((word) => `the document uses internal wording (${word})`);
  const banned = new Set(hashes);
  const hits = new Set(wordsOf(text).map(sha256).filter((hash) => banned.has(hash)));
  for (const hash of hits) problems.push(`the document names a private project (sha256 ${hash.slice(0, 12)}…)`);
  return problems;
};

/** The links to the document from the rest of the repository, and the absence of copied principle text. */
export const checkInboundLinks = ({ doc, claude, planner, reviewer, spec }) => {
  const problems = [];
  const claudeBlock = flat(claude);
  if (!claude.includes('](docs/design-principles.md)')) problems.push('CLAUDE.md does not link `docs/design-principles.md`');
  if (!planner.includes('docs/design-principles.md')) problems.push('.claude/agents/planner.md does not cite `docs/design-principles.md`');
  if (!reviewer.includes('docs/design-principles.md')) {
    problems.push('.claude/agents/adversarial-reviewer.md does not cite `docs/design-principles.md`');
  }

  const conventions = flat(sectionOf(claude, '## Technical conventions'));
  if (!/kept apart from the component's operational controls/.test(conventions) || !conventions.includes('"Demo"')) {
    problems.push('CLAUDE.md: the Storybook paragraph has no "Demo" rule for the demo and test controls of a story');
  }

  const section114 = sectionOf(spec, '### 1.14 Design principles');
  if (!section114.includes('](../design-principles.md)')) problems.push('spec §1.14 does not link `../design-principles.md`');
  const lines = proseLines(spec);
  const at114 = lines.indexOf('### 1.14 Design principles');
  const last113 = lines.reduce((last, line, i) => (/^#### 1\.13\.\d+ /.test(line) ? i : last), -1);
  const at2 = lines.findIndex((line) => line.startsWith('## 2. '));
  if (at114 !== -1 && !(at114 > last113 && at114 < at2)) {
    problems.push('spec §1.14 must sit after the last §1.13.x and before §2');
  }
  const section110 = sectionOf(spec, lines.find((line) => line.startsWith('### 1.10 ')) ?? '### 1.10');
  if (!section110.includes('](../design-principles.md#10-mobile-selection-input-and-overlays)')) {
    problems.push('spec §1.10 does not link principle 10 of `docs/design-principles.md`');
  }

  for (const { heading } of PRINCIPLES) {
    const sentence = firstSentence(sectionOf(sectionOf(doc, heading), '### Statement'));
    if (sentence && claudeBlock.includes(sentence)) {
      problems.push(`CLAUDE.md copies the statement of principle "${heading.slice(3)}": link it instead`);
    }
  }
  return problems;
};

// ---------------------------------------------------------------------------------------------------------------

const sources = () => ({
  doc: read(DOC_PATH),
  claude: read('CLAUDE.md'),
  planner: read('.claude/agents/planner.md'),
  reviewer: read('.claude/agents/adversarial-reviewer.md'),
  spec: read('docs/planning/design-system-spec.md'),
});

describe('design principles document (#755)', () => {
  it('exists', () => {
    expect(exists(DOC_PATH)).toBe(true);
  });

  it('has the fixed sections and the ten principles, in order', () => {
    expect(checkHeadings(read(DOC_PATH))).toEqual([]);
  });

  it('gives every principle its level, then the seven subsections, none empty, and a test file to verify it', () => {
    expect(checkPrinciples(read(DOC_PATH))).toEqual([]);
  });

  it('defines the levels and states the precedence with its typical cases', () => {
    expect(checkLevelsAndPrecedence(read(DOC_PATH))).toEqual([]);
  });

  it('states the five mobile rules and the vocabulary of a review finding', () => {
    expect(checkMobileAndFindings(read(DOC_PATH))).toEqual([]);
  });

  it('resolves every relative link, anchor and backticked repository path, with no line numbers', () => {
    expect(checkReferences(read(DOC_PATH), DOC_PATH)).toEqual([]);
  });

  it('is outward-facing: no internal roles, tools or personal names', () => {
    expect(checkLanguage(read(DOC_PATH))).toEqual([]);
  });

  it('is linked from CLAUDE.md, the planner and reviewer definitions and spec §1.14 and §1.10, without copied text', () => {
    expect(checkInboundLinks(sources())).toEqual([]);
  });
});

describe('design principles guard: negative cases', () => {
  const doc = read(DOC_PATH);

  it('slugify follows GitHub anchors', () => {
    expect(slugify('10. Mobile: selection, input and overlays')).toBe('10-mobile-selection-input-and-overlays');
    expect(slugify('1.1 List Report (list with filters) — **difficulty: medium-high**')).toBe(
      '11-list-report-list-with-filters--difficulty-medium-high',
    );
    expect(slugify('Domain rules (see `docs/a.md` §1)')).toBe('domain-rules-see-docsamd-1');
    expect([...anchorsOf('## A\n### Why\n## B\n### Why\n```\n## Not a heading\n```')]).toEqual(['a', 'why', 'b', 'why-1']);
  });

  it('names a missing or renamed heading', () => {
    expect(checkHeadings(doc.replace('## 4. Off-screen state visibility', '## 4. Off-screen state'))).toEqual([
      'missing heading "## 4. Off-screen state visibility"',
    ]);
    expect(checkHeadings('')).toHaveLength(REQUIRED_HEADINGS.length);
    // A heading quoted inside a line does not count.
    expect(checkHeadings(`text ${REQUIRED_HEADINGS.join(' ')}`)).toHaveLength(REQUIRED_HEADINGS.length);
  });

  it('names a heading out of order', () => {
    const swapped = doc.replace('## How to use this document', '## TEMP').replace('## Levels', '## How to use this document').replace('## TEMP', '## Levels');
    expect(checkHeadings(swapped)).toContain('heading "## Levels" comes before "## How to use this document"');
  });

  it('names the principle and the subsection that is missing', () => {
    const section = sectionOf(doc, PRINCIPLES[2].heading);
    const broken = doc.replace(section, section.replace('### How to verify\n', ''));
    expect(checkPrinciples(broken)).toContain('principle "3. Overflow and truncation affordance": missing subsection "### How to verify"');
  });

  it('names an empty subsection, a wrong level and a "How to verify" with no existing test', () => {
    const section = sectionOf(doc, PRINCIPLES[0].heading);
    const allowed = sectionOf(section, '### Allowed exceptions');
    const emptied = doc.replace(section, section.replace(allowed, '\n\n'));
    expect(checkPrinciples(emptied)).toContain('principle "1. Spatial stability": subsection "### Allowed exceptions" is empty');

    const relevelled = doc.replace(`**Level:** ${CONSTRAINT}\n`, `**Level:** ${DEFAULT}\n`);
    expect(checkPrinciples(relevelled).join('\n')).toMatch(/principle "6\. Mouse, keyboard and touch parity": the first line must be/);

    expect(checkPrinciples(doc, { fileExists: () => false }).join('\n')).toMatch(
      /principle "1\. Spatial stability": "### How to verify" cites no existing test file/,
    );
  });

  it('names a missing precedence case, mobile rule or finding area', () => {
    expect(checkLevelsAndPrecedence(doc.replace('**7 vs 4:', '**7 versus 4:'))).toEqual([
      'the precedence section does not resolve the case "7 vs 4"',
    ]);
    expect(checkMobileAndFindings(doc.replace('3. **Contextual keyboard and no iOS zoom.**', '3. **Keyboard.**'))).toEqual([
      'principle 10: mandatory rule "3. **Contextual keyboard and no iOS zoom.**" is missing',
    ]);
    expect(checkMobileAndFindings(doc.replaceAll('`hick-law`', '`hicks-law`'))).toEqual([
      'the finding classification does not name `hick-law`',
    ]);
  });

  it('names a broken link, a broken anchor, a missing path and a line reference', () => {
    const problems = checkReferences(
      [
        'See [gone](../packages/core/src/gone/Gone.tsx), [here](#no-such-heading),',
        '[spec](planning/design-system-spec.md#no-such-section), `e2e/gone.spec.ts` and `Field.tsx:12`.',
        'An external [link](https://example.org/x) and [`CLAUDE.md`](../CLAUDE.md#technical-conventions) are fine.',
      ].join('\n'),
      DOC_PATH,
    );
    expect(problems).toEqual([
      'link "../packages/core/src/gone/Gone.tsx": "packages/core/src/gone/Gone.tsx" does not exist',
      'link "#no-such-heading": no heading of the document has this anchor',
      'link "planning/design-system-spec.md#no-such-section": "docs/planning/design-system-spec.md" has no heading with the anchor "#no-such-section"',
      'path `e2e/gone.spec.ts` does not exist in the repository',
      '"Field.tsx:12" cites a line number: cite the file and the exported name instead',
    ]);
  });

  it('names internal wording: roles, counters, models and personal names', () => {
    for (const text of [
      'As the planner asked.',
      'The tester found it.',
      'The developer fixed it.',
      'The reviewer approved.',
      'An adversarial pass.',
      'After the second rejection.',
      'Fixed in round 2.',
      'In the second round.',
      'Claude wrote this.',
      'Written with Opus.',
      'Sonnet, low risk.',
      'A Haiku model.',
      'GPT-5 said so.',
      'Daniele confirmed.',
      'Per Ingusci.',
      'The owner Utumno1984 decided.',
    ]) {
      expect(checkLanguage(text), text).not.toEqual([]);
    }
  });

  it('allows CLAUDE.md, a round trip and links to the repository on GitHub', () => {
    expect(checkLanguage('See [`CLAUDE.md`](../CLAUDE.md) and [#729](https://github.com/Utumno1984/formrail/issues/729).')).toEqual([]);
    expect(checkLanguage('Each surprise costs a round trip.')).toEqual([]);
  });

  it('names a private name by its hash, as one word or as two consecutive words', () => {
    const hashes = [sha256('acme-secret')];
    expect(checkLanguage('Built for Acme-Secret.', hashes)).toHaveLength(1);
    expect(checkLanguage('Built for acme secret.', hashes)).toHaveLength(1);
    expect(checkLanguage('Built for acme.', hashes)).toEqual([]);
    expect(PRIVATE_NAME_HASHES.every((hash) => /^[0-9a-f]{64}$/.test(hash))).toBe(true);
  });

  it('names every inbound link that is removed, and a statement copied into CLAUDE.md', () => {
    const real = sources();
    expect(checkInboundLinks({ ...real, claude: real.claude.replace('](docs/design-principles.md)', ']()') })).toContain(
      'CLAUDE.md does not link `docs/design-principles.md`',
    );
    expect(checkInboundLinks({ ...real, planner: real.planner.replaceAll('docs/design-principles.md', 'docs/x.md') })).toEqual([
      '.claude/agents/planner.md does not cite `docs/design-principles.md`',
    ]);
    expect(checkInboundLinks({ ...real, reviewer: real.reviewer.replaceAll('docs/design-principles.md', 'docs/x.md') })).toEqual([
      '.claude/agents/adversarial-reviewer.md does not cite `docs/design-principles.md`',
    ]);
    expect(checkInboundLinks({ ...real, spec: real.spec.replace('](../design-principles.md)', ']()') })).toEqual([
      'spec §1.14 does not link `../design-principles.md`',
    ]);
    expect(
      checkInboundLinks({ ...real, spec: real.spec.replace('](../design-principles.md#10-mobile-selection-input-and-overlays)', ']()') }),
    ).toEqual(['spec §1.10 does not link principle 10 of `docs/design-principles.md`']);
    expect(checkInboundLinks({ ...real, claude: real.claude.replace('"Demo"', 'Demo') })).toEqual([
      'CLAUDE.md: the Storybook paragraph has no "Demo" rule for the demo and test controls of a story',
    ]);

    const statement = firstSentence(sectionOf(sectionOf(real.doc, PRINCIPLES[6].heading), '### Statement'));
    expect(checkInboundLinks({ ...real, claude: `${real.claude}\n${statement}\n` })).toEqual([
      'CLAUDE.md copies the statement of principle "7. Progressive disclosure": link it instead',
    ]);
  });

  it('names a §1.14 placed outside §1.13 and §2', () => {
    const real = sources();
    const section = `### 1.14 Design principles\n${sectionOf(real.spec, '### 1.14 Design principles')}`;
    const moved = real.spec.replace(section, '').replace('## 3. Free vs Pro segmentation', `${section}\n## 3. Free vs Pro segmentation`);
    expect(checkInboundLinks({ ...real, spec: moved })).toContain('spec §1.14 must sit after the last §1.13.x and before §2');
  });
});
