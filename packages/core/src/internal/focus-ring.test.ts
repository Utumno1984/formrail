import { describe, expect, it } from 'vitest';
import * as ring from './focus-ring';
import tokensCss from '../styles/tokens.css?raw';

// Pins the declarations of each variant (#863): a geometry or colour change is a decision, not a side effect.
const HIGHLIGHT = 'forced-colors:focus-visible:[outline-color:Highlight]';

const expected: Record<string, string> = {
  FOCUS_RING_INSET: `focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:-outline-offset-2 ${HIGHLIGHT}`,
  FOCUS_RING_INSET_ERROR: `focus-visible:[outline:2px_solid_var(--color-rop-error)] focus-visible:-outline-offset-2 ${HIGHLIGHT}`,
  FOCUS_RING_FILLED: `focus-visible:[outline:2px_solid_var(--color-rop-primary-contrast)] focus-visible:-outline-offset-4 ${HIGHLIGHT}`,
  FOCUS_RING_FILLED_XS: `focus-visible:[outline:2px_solid_var(--color-rop-primary-contrast)] focus-visible:-outline-offset-3 ${HIGHLIGHT}`,
  FOCUS_RING_CONTENT: `focus-visible:[outline:2px_solid_currentColor] focus-visible:-outline-offset-2 ${HIGHLIGHT}`,
  FOCUS_RING_INSET_DEEP: `focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:-outline-offset-4 ${HIGHLIGHT}`,
  FOCUS_RING_OUTSET: `focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:outline-offset-2 ${HIGHLIGHT}`,
  FOCUS_RING_OUTSET_WITHIN:
    'has-[input:focus-visible]:[outline:2px_solid_var(--color-rop-focus)] has-[input:focus-visible]:outline-offset-2 forced-colors:has-[input:focus-visible]:[outline-color:Highlight]',
};

describe('focus ring constants', () => {
  it('exports exactly the documented variants', () => {
    expect(Object.keys(ring).sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s keeps its declarations', (name, value) => {
    expect((ring as Record<string, string>)[name]).toBe(value);
  });

  it.each(Object.entries(ring))('%s is outline only, gated on the focus state, with Highlight in forced-colors', (_name, value) => {
    expect(value).toMatch(/^(?:has-\[input:focus-visible\]|focus-visible):\[outline:2px_solid_(?:var\(--color-rop-[a-z-]+\)|currentColor)\]/);
    expect(value).not.toMatch(/(?:^|\s)(?:shadow|ring)(?:-|\s|$)|box-shadow/);
    expect(value).toContain('[outline-color:Highlight]');
    expect(value).toMatch(/forced-colors:(?:has-\[input:focus-visible\]|focus-visible):\[outline-color:Highlight\]/);
    // Every utility of the ring is behind the focus state (a bare utility would draw the ring at rest).
    for (const part of value.split(' ')) expect(part, part).toMatch(/^(?:has-\[input:focus-visible\]|focus-visible|forced-colors):/);
  });

  it('the colour of a variant is a token declared by tokens.css', () => {
    for (const [key, value] of Object.entries(ring)) {
      // The content variant has no token: its line is the colour of the content (pinned below).
      if (key === 'FOCUS_RING_CONTENT') continue;
      const name = /var\((--color-rop-[a-z-]+)\)/.exec(value)![1]!;
      expect(tokensCss, name).toContain(`${name}:`);
    }
  });

  it('only the filled and error variants leave the focus token, and never use the primary', () => {
    // And the content variant (currentColor, pinned below).
    for (const [name, value] of Object.entries(ring)) {
      expect(value, name).not.toContain('--color-rop-primary)');
      if (!/FILLED|ERROR|CONTENT/.test(name)) expect(value, name).toContain('var(--color-rop-focus)');
    }
  });

  it('FOCUS_RING_CONTENT draws a 2px currentColor line inside the contour', () => {
    const declarations = ring.FOCUS_RING_CONTENT.split(' ');
    expect(declarations).toContain('focus-visible:[outline:2px_solid_currentColor]');
    expect(declarations).toContain('focus-visible:-outline-offset-2');
    expect(ring.FOCUS_RING_CONTENT).not.toContain('var(');
    expect(ring.FOCUS_RING_CONTENT).not.toMatch(/(?:^|\s)focus-visible:outline-offset/);
  });
});

describe('focus ring and consumer classes', () => {
  it('a consumer outline colour class does not drop the forced-colors Highlight utility (tailwind-merge)', async () => {
    const { cn } = await import('../utils/cn');
    for (const value of Object.values(ring)) {
      const merged = cn(value, 'focus-visible:outline-red-500');
      expect(merged).toContain('[outline-color:Highlight]');
      expect(merged).toContain('focus-visible:outline-red-500');
    }
  });
});
