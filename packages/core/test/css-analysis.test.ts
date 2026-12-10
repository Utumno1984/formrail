import { describe, expect, it } from 'vitest';
import { findGlobalLeaks, splitSelectorList } from './helpers/css-analysis';

const leaks = (selector: string) => findGlobalLeaks(`@layer components {\n${selector} { display: inline }\n}`);

describe('splitSelectorList', () => {
  it.each([
    ['.a, .b', ['.a', '.b']],
    ['.a:is(x, y)', ['.a:is(x, y)']],
    [':where(.a, div)', [':where(.a, div)']],
    ['.a:not(:empty, [hidden]), p', ['.a:not(:empty, [hidden])', 'p']],
    ['.a[data-x="x,y"], p', ['.a[data-x="x,y"]', 'p']],
    ['.a\\(, div', ['.a\\(', 'div']],
    ['.grid-cols-\\[minmax\\(0\\,1fr\\)\\]', ['.grid-cols-\\[minmax\\(0\\,1fr\\)\\]']],
  ])('%s', (input, expected) => {
    expect(splitSelectorList(input)).toEqual(expected);
  });
});

// A selector is a global leak unless every selector of its list is tied to a class (a `:where()` counts only when
// every alternative inside it starts with a class).
describe('findGlobalLeaks: selectors', () => {
  it.each<[string, boolean]>([
    [':where(.a :is(div,p):only-child:not(:empty,[hidden],[popover]))', false],
    ['.a:is(x,y)', false],
    ['.a, .b', false],
    [':where(.a, .b)', false],
    [':where(div)', true],
    [':where(.a, div)', true],
    [':where(:is(div,p))', true],
    [':is(div, .a)', true],
    ['div, .a', true],
    ['.a, p', true],
    [':where(.a) , h1', true],
    [':where(.a) h1', true],
    [':where(.a) :is(div)', true],
    ['.a\\(, div', true],
    ['.a[data-x="x,y"]', false],
    [':where(.a :is(div,p):only-child:not(:empty,[hidden],[popover],[class],[style]))', false],
  ])('%s leaks: %s', (selector, leaking) => {
    expect(leaks(selector).length > 0).toBe(leaking);
  });
});
