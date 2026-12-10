import { describe, expect, it } from 'vitest';
import { splitMarginClasses } from './margin-classes';

const MARGINS = [
  'm-2', 'mx-auto', 'my-px', 'mt-1', 'mr-1.5', 'mb-1/2', 'ml-0', 'ms-4', 'me-4', 'mbs-2', 'mbe-2', // every side
  '-mt-1', '-mx-px', 'm-gutter', 'm-[3px]', 'mt-[var(--x)]', 'm-(--x)', 'ms-(length:--x)', // negative, named, arbitrary
  '!m-2', 'm-2!', '-m-2!', '!-m-2', 'md:!m-2', // important
  'md:m-2', 'hover:ms-4', 'hover:-mt-1', 'rtl:md:me-2', 'first:mt-0', 'peer-checked:m-2', // variants
  'data-[a:b]:m-2', 'supports-[display:grid]:m-2', 'supports-(--a:b):m-2', '[@media(width>=600px)]:m-2', // colons in brackets
  '[&:hover]:m-2', '[.dark_&]:m-2', '[&[data-a]]:m-2', '[&:hover]:data-[my_x]:m-2', // an arbitrary variant of the element itself
  '[margin:4px]', '[margin-top:4px]', '[margin-inline-start:var(--x)]', 'md:[margin:4px]', '![margin:4px]', '[margin:4px]!',
  'checked:m-2', // reads the state of the input: no effect on the root, but it must not reach the track either
];

const OTHERS = [
  'max-w-40', 'min-w-0', 'max-h-4', 'mix-blend-multiply', 'mask-none', 'mask-[url(a:m-2)]', // names that start with m
  'motion-safe:opacity-50', 'max-md:p-2', 'md:mix-blend-multiply', // a variant that starts with m
  'p-2', 'scroll-m-2', 'scroll-mt-2', 'space-x-2', '-translate-x-1', 'bg-red-500', 'rounded-sm', 'mb', 'my_switch', // others
  'bg-[url(http://m-2)]', 'data-[m-2]:p-2', '[--margin:4px]', '[margin-trim:block]', '[scroll-margin:4px]', // look-alikes
  'before:m-2', 'hover:after:m-2', '*:m-2', '**:m-2', '[&>span]:m-2', '[&_p]:mt-1', '[&+p]:m-2', '[&::after]:m-2', '[&~p]:m-2', '[&:hover_p]:m-2', // another box
];

describe('splitMarginClasses', () => {
  it.each(MARGINS)('%s is a margin', (name) => expect(splitMarginClasses(name)).toEqual({ margin: name, rest: '' }));
  it.each(OTHERS)('%s is not', (name) => expect(splitMarginClasses(name)).toEqual({ margin: '', rest: name }));

  it('splits a list in order, whatever the white space', () => {
    expect(splitMarginClasses(' m-2  p-2\n\tmd:mt-4 rounded-sm ')).toEqual({ margin: 'm-2 md:mt-4', rest: ' p-2 rounded-sm ' });
  });

  it.each([undefined, '', null, false])('no class (%s)', (none) => {
    expect(splitMarginClasses(none as undefined)).toEqual({ margin: '', rest: '' });
  });
});
