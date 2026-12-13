import { describe, expect, it } from 'vitest';
import { splitHostClasses, type HostClassFamily } from './margin-classes';

const MARGINS = [
  'm-2', 'mx-auto', 'my-px', 'mt-1', 'mr-1.5', 'mb-1/2', 'ml-0', 'ms-4', 'me-4', 'mbs-2', 'mbe-2', // every side
  '-mt-1', '-mx-px', 'm-gutter', 'm-[3px]', 'mt-[var(--x)]', 'm-(--x)', 'ms-(length:--x)', // negative, named, arbitrary
  '!m-2', 'm-2!', '-m-2!', '!-m-2', 'md:!m-2', // important
  'md:m-2', 'hover:ms-4', 'hover:-mt-1', 'rtl:md:me-2', 'first:mt-0', 'peer-checked:m-2', // variants
  'data-[a:b]:m-2', 'supports-[display:grid]:m-2', 'supports-(--a:b):m-2', '[@media(width>=600px)]:m-2', // colons in brackets
  '[&:hover]:m-2', '[.dark_&]:m-2', '[&[data-a]]:m-2', '[&:hover]:data-[my_x]:m-2', // an arbitrary variant of the element itself
  // #963 (review note of #1096): a `+`, `_`, `>` or `~` inside parentheses or a nested bracket is not a combinator.
  '[&:nth-child(2n+1)]:mt-2', '[&:has(+p)]:m-2', '[&[data-my_x]]:m-2', '[&:has(>p)]:m-2', '[&:not(.a~.b)]:m-2', '[&:is(.a_.b)]:m-2',
  '[.a_&]:m-2', '[.a>&]:m-2', '[.a+&]:m-2', '[.a~&]:m-2', '[&]:m-2', // a combinator before the `&` names an ancestor or a sibling of the element
  '[margin:4px]', '[margin-top:4px]', '[margin-inline-start:var(--x)]', 'md:[margin:4px]', '![margin:4px]', '[margin:4px]!',
  'checked:m-2', // reads the state of the input: no effect on the root, but it must not reach the track either
  'placeholder-shown:m-2', 'group-hover/after:m-2', 'peer-[.a_&_p]:m-2', // a state, a group named after a pseudo-element, a peer
];

const OTHERS = [
  'max-w-40', 'min-w-0', 'max-h-4', 'mix-blend-multiply', 'mask-none', 'mask-[url(a:m-2)]', // names that start with m
  'motion-safe:opacity-50', 'max-md:p-2', 'md:mix-blend-multiply', // a variant that starts with m
  'p-2', 'scroll-m-2', 'scroll-mt-2', 'space-x-2', '-translate-x-1', 'bg-red-500', 'rounded-sm', 'mb', 'my_switch', // others
  'bg-[url(http://m-2)]', 'data-[m-2]:p-2', '[--margin:4px]', '[margin-trim:block]', '[scroll-margin:4px]', // look-alikes
  'before:m-2', 'hover:after:m-2', '*:m-2', '**:m-2', '[&>span]:m-2', '[&_p]:mt-1', '[&+p]:m-2', '[&::after]:m-2', '[&~p]:m-2', '[&:hover_p]:m-2', // another box
  // Another box, read at the top level of the brackets: after a nested bracket or parentheses, after an ancestor.
  '[&[data-a]_p]:m-2', '[&:not(.a)>p]:m-2', '[.a_&_p]:m-2', '[.a_&::before]:m-2', 'md:[&>span]:m-2', '[&>span]:hover:m-2',
  '[:where(&)_p]:m-2', '[:is(&)>p]:m-2', '[:is(.a,&)~p]:m-2', // after an `&` inside parentheses
  // Every pseudo-element variant.
  'placeholder:m-2', 'file:m-2', 'marker:m-2', 'selection:m-2', 'first-letter:m-2', 'first-line:m-2', 'backdrop:m-2',
  'details-content:m-2', 'open:details-content:mt-2',
];

const WIDTHS = [
  'w-64', 'w-full', 'w-[200px]', 'w-(--x)', 'w-1/2', 'min-w-0', 'min-w-[10rem]', 'max-w-xs', 'max-w-40', 'max-w-none', // every property
  '!w-4', 'w-4!', 'md:w-64', 'hover:max-w-xs', 'rtl:md:min-w-0', '[&:hover]:w-4', // important, variants
];

const NOT_WIDTHS = [
  'h-4', 'min-h-0', 'max-h-4', 'size-4', 'wrap-anywhere', 'whitespace-nowrap', 'will-change-auto', 'w', 'aw-4', 'inset-x-0',
  'before:w-4', '[&>span]:w-4', 'scroll-w-4', '[width:4px]',
];

// Checked against Tailwind v4 (`candidatesToCss` of its design system): every placement below is a utility it emits.
const PLACEMENTS = [
  'flex-1', 'flex-0', 'flex-12', 'flex-auto', 'flex-none', 'flex-initial', 'flex-[2_2_0%]', 'flex-(--x)', 'flex-1/2', // flex
  'flex-grow', 'flex-grow-0', 'flex-grow-[2]', 'flex-shrink', 'flex-shrink-0', 'flex-shrink-(--x)', // flex-grow, flex-shrink
  'basis-64', 'basis-1/2', 'basis-full', 'basis-[10rem]', 'basis-xs', // flex-basis
  'grow', 'grow-0', 'grow-2', 'grow-[2]', 'grow-(--x)', 'shrink', 'shrink-0', 'shrink-[2]', 'grow!', '!shrink', // grow and shrink
  'self-end', 'self-auto', 'self-stretch', 'justify-self-end', 'justify-self-center', // self alignment
  'place-self-end', 'place-self-center', // self alignment on both axes
  'col-span-2', 'col-span-full', 'row-span-2', 'row-span-full', // grid spans
  'col-start-2', 'col-start-auto', 'col-end-3', 'col-end-[span_2]', 'row-start-1', 'row-end-auto', '-col-start-1', // grid lines
  'col-2', 'col-10', 'col-auto', 'col-[span_2]', 'col-[2]', 'col-(--x)', '-col-2', '-col-[2]', // grid-column
  'row-2', 'row-auto', 'row-[span_2/span_2]', 'row-(--x)', '-row-1', 'row-2!', // grid-row
  'order-2', 'order-0', 'order-first', 'order-last', 'order-none', 'order-[2]', 'order-(--x)', '-order-1', '-order-[2]', // order
  '!-order-1', // order
  'md:flex-1', 'hover:self-end', 'rtl:md:order-2', 'flex-1!', '[&:hover]:col-span-2', 'md:col-3', 'flex-[2]!', // variants, important
];

const NOT_PLACEMENTS = [
  'flex', 'flex-row', 'flex-col', 'flex-wrap', 'flex-nowrap', 'flex-row-reverse', 'flex-col-reverse', 'flex-wrap-reverse',
  'flex-row!', 'inline-flex', 'grid', 'growx', 'shrinkx', 'place-items-end', 'place-content-center', 'justify-items-end',
  'justify-between', 'items-center', 'self', 'order', 'grid-cols-2', 'grid-rows-2', 'grid-flow-col', 'gap-2', 'w-4',
  '-col-span-2', 'columns-2', 'col-start', 'col', 'row', 'place-self', '[order:2]', '[width:4px]', '[flex:1]',
  'after:flex-1', '[&>span]:order-2', '*:grow', 'details-content:col-2',
  // A class of the app's own with a name like a utility: only the values Tailwind accepts are placements.
  'flex-center', 'flex-column', 'order-summary', 'grow-animation', 'shrink-wrap', 'col-main', 'row-header', 'flex-grow-x',
  // Not a value Tailwind accepts: a leading zero, a fraction off `flex`, a negative keyword, a modifier, a negative flex.
  'flex-01', 'order-02', 'col-2/3', 'flex-1/x', '-order-first', '-col-auto', '-flex-1', '-grow', 'flex-[2]/50', 'col-[2]x',
  'flex--1', 'order-', 'col-', 'grow-', 'flex-[]', 'order-()',
];

const split = (name: string, families: readonly HostClassFamily[]) => splitHostClasses(name, families);

describe('splitHostClasses: margin', () => {
  it.each(MARGINS)('%s is a margin', (name) => expect(split(name, ['margin'])).toEqual({ host: name, rest: '' }));
  it.each(OTHERS)('%s is not', (name) => expect(split(name, ['margin'])).toEqual({ host: '', rest: name }));
  it.each([...WIDTHS, ...PLACEMENTS])('%s is not a margin', (name) => expect(split(name, ['margin'])).toEqual({ host: '', rest: name }));

  it('splits a list in order, whatever the white space', () => {
    expect(split(' m-2  p-2\n\tmd:mt-4 rounded-sm ', ['margin'])).toEqual({ host: 'm-2 md:mt-4', rest: ' p-2 rounded-sm ' });
  });

  it.each([undefined, '', null, false])('no class (%s)', (none) => {
    expect(splitHostClasses(none as undefined, ['margin'])).toEqual({ host: '', rest: '' });
  });
});

describe('splitHostClasses: width', () => {
  it.each(WIDTHS)('%s is a width', (name) => expect(split(name, ['width'])).toEqual({ host: name, rest: '' }));
  it.each([...NOT_WIDTHS, ...MARGINS, ...PLACEMENTS])('%s is not', (name) => expect(split(name, ['width'])).toEqual({ host: '', rest: name }));
});

describe('splitHostClasses: placement', () => {
  it.each(PLACEMENTS)('%s is a placement', (name) => expect(split(name, ['placement'])).toEqual({ host: name, rest: '' }));
  it.each([...NOT_PLACEMENTS, ...MARGINS, ...WIDTHS])('%s is not', (name) => expect(split(name, ['placement'])).toEqual({ host: '', rest: name }));
});

describe('splitHostClasses: several families', () => {
  it('takes the classes of every family asked for, in order, and leaves the others', () => {
    const className = 'p-2 w-64 m-2 bg-red-500 flex-1 md:max-w-xs after:w-4 self-end flex-col';
    expect(split(className, ['margin', 'width', 'placement'])).toEqual({
      host: 'w-64 m-2 flex-1 md:max-w-xs self-end',
      rest: 'p-2 bg-red-500 after:w-4 flex-col',
    });
    // NumberInput (#1076): its width stays on the input, its place in the parent goes to the root.
    expect(split(className, ['margin', 'placement'])).toEqual({
      host: 'm-2 flex-1 self-end',
      rest: 'p-2 w-64 bg-red-500 md:max-w-xs after:w-4 flex-col',
    });
  });

  it('no family: every class stays', () => {
    expect(split('m-2 w-64 flex-1', [])).toEqual({ host: '', rest: 'm-2 w-64 flex-1' });
  });
});
