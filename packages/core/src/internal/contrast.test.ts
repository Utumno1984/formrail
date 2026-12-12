import { afterEach, describe, expect, it } from 'vitest';
import { backgroundBehind, contrastRatio, luminance, parseColour, toHex } from './contrast';

describe('parseColour: computed colour forms; unknown forms are skipped (#1039)', () => {
  // input -> verdict: a colour, or null (no warning, no exception).
  it.each([
    ['rgb(196, 205, 214)', [196, 205, 214]],
    ['rgba(196, 205, 214, 1)', [196, 205, 214]],
    ['rgb(196 205 214)', [196, 205, 214]],
    ['rgb(196 205 214 / 1)', [196, 205, 214]],
    ['rgb(196 205 214 / 100%)', [196, 205, 214]],
    ['color(srgb 1 1 1)', [255, 255, 255]],
    ['color(srgb 0.768627 0.803922 0.839216)', [196, 205, 214]],
    ['color(srgb 0 0 0 / 1)', [0, 0, 0]],
    ['#c4cdd6', [196, 205, 214]],
    ['#FFF', [255, 255, 255]],
    ['  rgb(0, 0, 0)  ', [0, 0, 0]],
    ['rgb(100%, 0%, 50%)', [255, 0, 127.5]],
  ])('%s is read', (input, expected) => {
    const colour = parseColour(input);
    expect(colour).not.toBeNull();
    colour!.forEach((c, i) => expect(c).toBeCloseTo(expected[i]!, 0));
  });

  it.each([
    [''],
    ['currentcolor'],
    ['transparent'],
    ['red'],
    ['rgba(196, 205, 214, 0.5)'],
    ['rgba(196, 205, 214, 0)'],
    ['rgb(196 205 214 / 50%)'],
    ['color(srgb 1 1 1 / 0.2)'],
    ['color(display-p3 1 1 1)'],
    ['oklch(0.5 0.1 200)'],
    ['rgb(1, 2)'],
    ['#12345'],
    ['rgba(1, 2, 3, abc)'],
  ])('%j is skipped (null)', (input) => {
    expect(parseColour(input)).toBeNull();
  });

  it('clamps out-of-range channels', () => {
    expect(parseColour('rgb(300, -5, 10)')).toEqual([255, 0, 10]);
  });
});

describe('luminance and contrastRatio', () => {
  it('black on white is 21:1, a colour on itself 1:1, and the order does not matter', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5);
    expect(contrastRatio([10, 20, 30], [10, 20, 30])).toBe(1);
  });

  it('the figures of the project: #c4cdd6 on white is 1.6:1, #767676 on white 4.5:1', () => {
    expect(contrastRatio([196, 205, 214], [255, 255, 255])).toBeCloseTo(1.6, 1);
    expect(contrastRatio([0x76, 0x76, 0x76], [255, 255, 255])).toBeCloseTo(4.54, 2);
  });

  it('weights green most, red next, blue least', () => {
    expect(luminance([0, 255, 0])).toBeGreaterThan(luminance([255, 0, 0]));
    expect(luminance([255, 0, 0])).toBeGreaterThan(luminance([0, 0, 255]));
    expect(luminance([0, 0, 0])).toBe(0);
    expect(luminance([255, 255, 255])).toBeCloseTo(1, 5);
  });

  it('uses the linear branch below 0.03928 and the power branch above', () => {
    expect(luminance([10, 10, 10])).toBeCloseTo(10 / 255 / 12.92, 6);
    expect(luminance([128, 128, 128])).toBeCloseTo(0.2159, 3);
  });

  it('toHex pads and rounds', () => {
    expect(toHex([0, 5, 255])).toBe('#0005ff');
    expect(toHex([195.6, 204.5, 213.9])).toBe('#c4cdd6');
  });
});

describe('backgroundBehind', () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.style.removeProperty('--color-rop-surface');
  });
  const mount = (html: string) => {
    document.body.innerHTML = html;
    return document.getElementById('target')!;
  };

  it('is the first opaque ancestor, the element itself included', () => {
    expect(backgroundBehind(mount('<div style="background: #112233"><div><p id="target"></p></div></div>'))).toEqual([17, 34, 51]);
    expect(backgroundBehind(mount('<div style="background: #112233"><p id="target" style="background: #445566"></p></div>'))).toEqual([68, 85, 102]);
  });

  it('is the surface token when no ancestor is opaque, white without a token, null for a token it cannot read', () => {
    expect(backgroundBehind(mount('<div><p id="target"></p></div>'))).toEqual([255, 255, 255]);
    document.documentElement.style.setProperty('--color-rop-surface', '#101010');
    expect(backgroundBehind(mount('<div><p id="target"></p></div>'))).toEqual([16, 16, 16]);
    document.documentElement.style.setProperty('--color-rop-surface', 'color-mix(in oklab, red, blue)');
    expect(backgroundBehind(mount('<div><p id="target"></p></div>'))).toBeNull();
  });

  it('is null over an image or gradient, and over a semi-transparent colour', () => {
    expect(backgroundBehind(mount('<div style="background-image: linear-gradient(red, blue)"><p id="target"></p></div>'))).toBeNull();
    expect(backgroundBehind(mount('<div style="background-color: rgba(0, 0, 0, 0.4)"><p id="target"></p></div>'))).toBeNull();
    // A gradient above the opaque colour is met first.
    expect(
      backgroundBehind(mount('<div style="background: #fff"><div style="background-image: linear-gradient(red, blue)"><p id="target"></p></div></div>')),
    ).toBeNull();
  });
});
