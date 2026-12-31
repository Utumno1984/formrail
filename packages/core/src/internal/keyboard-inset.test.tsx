import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepFieldInView } from './keyboard-inset';
import { trackVisualViewport } from './visual-viewport';

// jsdom has no layout: every box is declared here. The browser's own geometry is in e2e/modal-keyboard.spec.ts.
const VIEW = { offsetTop: 0, height: 500 };

interface Box {
  top: number;
  height: number;
  clientTop?: number;
  clientHeight?: number;
  scrollHeight?: number;
}

function place(node: HTMLElement, { top, height, clientTop = 0, clientHeight = height, scrollHeight = clientHeight }: Box) {
  node.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect;
  for (const [key, value] of Object.entries({ clientTop, clientHeight, scrollHeight, offsetHeight: height })) {
    Object.defineProperty(node, key, { value, configurable: true });
  }
}

const PANEL: [string, Box] = ['position: fixed; overflow-y: hidden', { top: 0, height: 500 }];

/** `[style, box]` of the containers, outside in; the last one holds a field with a control in it. */
function build(containers: [string, Box][], field: Box, control: Box = { top: field.top + 20, height: 32 }) {
  let parent: HTMLElement = document.body;
  for (const [style, box] of containers) {
    const node = document.createElement('div');
    node.style.cssText = style;
    place(node, box);
    parent.append(node);
    parent = node;
  }
  const root = document.createElement('div');
  root.style.cssText = 'scroll-margin-top: 8px; scroll-margin-bottom: 8px';
  const input = document.createElement('input');
  root.append(input);
  parent.append(root);
  input.focus();
  place(root, field);
  place(input, control);
  return root;
}

let scrolled: string[];
beforeEach(() => {
  scrolled = [];
  vi.stubGlobal('innerHeight', 800);
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this instanceof HTMLInputElement ? 'control' : 'field');
  };
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const run = (field: Element, change = -1) => {
  keepFieldInView(field, VIEW, change);
  return scrolled;
};

const BODY: Box = { top: 100, height: 200, scrollHeight: 900 };

describe('keepFieldInView: the container that scrolls the field (#615)', () => {
  it.each([
    ['whole in it, on both edges', { top: 100, height: 180 }, []],
    ['on its lower edge', { top: 200, height: 100 }, []],
    ['1px past its lower edge', { top: 201, height: 100 }, ['field']],
    ['1px past its upper edge', { top: 99, height: 100 }, ['field']],
  ] as const)('a field %s', (_name, field, expected) => {
    expect(run(build([PANEL, ['overflow-y: auto', BODY]], field))).toEqual(expected);
  });

  it.each([0, 1])('the visual viewport did not become lower (%d): a field out of its container is where the user left it', (change) => {
    expect(run(build([PANEL, ['overflow-y: auto', BODY]], { top: 280, height: 100 }), change)).toEqual([]);
  });

  it.each([
    ['1px past its lower edge', { top: 450, height: 51 }, ['field']],
    ['1px past its upper edge', { top: -1, height: 51 }, ['field']],
    ['on both edges', { top: 0, height: 500 }, []],
  ] as const)('the visual viewport, in and out of a panel: a field %s', (_name, field, expected) => {
    expect(run(build([], field), 0)).toEqual(expected);
    scrolled = [];
    expect(run(build([PANEL], field), 0)).toEqual(expected);
  });

  it.each([
    ['on both edges', { top: 100, height: 400 }, []],
    ['1px past its upper edge', { top: 99, height: 100 }, ['field']],
    ['1px past its lower edge', { top: 401, height: 100 }, ['field']],
  ] as const)('a visual viewport the keyboard has moved down, in and out of a panel: a field %s', (_name, field, expected) => {
    const moved = { offsetTop: 100, height: 400 };
    keepFieldInView(build([], field), moved, 0);
    expect(scrolled).toEqual(expected);
    scrolled = [];
    keepFieldInView(build([PANEL], field), moved, 0);
    expect(scrolled).toEqual(expected);
  });

  it('a keyboard that closes scrolls nothing in a panel; outside one, a field out of the screen still is', () => {
    const field: Box = { top: -60, height: 51 };
    expect(run(build([PANEL, ['overflow-y: auto', BODY]], field), 1)).toEqual([]);
    expect(run(build([['overflow-y: auto', BODY]], field), 1)).toEqual(['field']);
  });

  it('outside a panel the container is not compared, and the room is the window', () => {
    expect(run(build([['overflow-y: auto', BODY]], { top: 280, height: 100 }))).toEqual([]);
    expect(run(build([['overflow-y: auto', BODY]], { top: 300, height: 250 }))).toEqual(['field']);
  });

  it.each([
    ['a lower border or scrollbar covers it', { ...BODY, clientHeight: 185 }, { top: 190, height: 100 }, ['field']],
    ['clear of a lower border or scrollbar', { ...BODY, clientHeight: 185 }, { top: 185, height: 100 }, []],
    ['an upper border covers it', { ...BODY, clientTop: 10, clientHeight: 190 }, { top: 105, height: 100 }, ['field']],
    ['clear of an upper border', { ...BODY, clientTop: 10, clientHeight: 190 }, { top: 200, height: 100 }, []],
  ] as const)('measured inside the borders: %s', (_name, body, field, expected) => {
    expect(run(build([PANEL, ['overflow-y: auto', body]], field))).toEqual(expected);
  });

  it.each([
    ['overflow visible', 'overflow-y: visible', BODY],
    ['overflow clip', 'overflow-y: clip', BODY],
    ['content that fits', 'overflow-y: auto', { ...BODY, scrollHeight: 200 }],
  ] as const)('%s: it does not scroll the field', (_name, style, body) => {
    expect(run(build([PANEL, [style, body]], { top: 280, height: 100 }))).toEqual([]);
  });

  it('nested: whole in the inner container, but the outer one hides that part of it', () => {
    const inner: Box = { top: 120, height: 300, scrollHeight: 900 };
    expect(run(build([PANEL, ['overflow-y: auto', BODY], ['overflow-y: auto', inner]], { top: 290, height: 100 }))).toEqual(['field']);
  });

  it('what scrolls behind a fixed panel is not its container', () => {
    const behind: Box = { top: 0, height: 50, scrollHeight: 900 };
    expect(run(build([['overflow-y: auto', behind], PANEL, ['overflow-y: auto', BODY]], { top: 150, height: 100 }))).toEqual([]);
  });

  it('a fixed panel that scrolls by itself is its container', () => {
    expect(run(build([['position: fixed; overflow-y: auto', BODY]], { top: 280, height: 100 }))).toEqual(['field']);
  });

  describe('a field taller than its container, margins included', () => {
    const out: Box = { top: 290, height: 32 };
    const within: Box = { top: 268, height: 32 };
    it.each([
      ['as tall as it: the field counts', 184, within, ['field']],
      ['1px taller, the control whole: nothing moves', 185, within, []],
      ['1px taller, the control cut: the control after the field', 185, out, ['field', 'control']],
    ] as const)('%s', (_name, height, control, expected) => {
      expect(run(build([PANEL, ['overflow-y: auto', BODY]], { top: 150, height }, control))).toEqual(expected);
    });

    it('nested: the room is the one of the lowest container', () => {
      const inner: Box = { top: 80, height: 320, scrollHeight: 900 };
      const field: Box = { top: 150, height: 250 };
      expect(run(build([PANEL, ['overflow-y: auto', BODY], ['overflow-y: auto', inner]], field, out))).toEqual(['field', 'control']);
    });
  });

  // The browser's own scroll is a stub here: what is left to do is what `keepFieldInView` does by itself.
  describe('a container too low for the control with its margins, which the browser leaves where it is', () => {
    const LOW: Box = { top: 100, height: 40, scrollHeight: 900 };
    /** How far the containers have scrolled, outside in, with a control of these margins. */
    const moved = (containers: [string, Box][], control: Box, [above, below] = [48, 8]) => {
      const field = build([PANEL, ...containers], { top: control.top - 28, height: control.height + 48 }, control);
      const input = field.querySelector('input')!;
      input.style.scrollMarginTop = `${above}px`;
      input.style.scrollMarginBottom = `${below}px`;
      const nodes: HTMLElement[] = [];
      for (let node = field.parentElement!; node.style.position !== 'fixed'; node = node.parentElement!) nodes.unshift(node);
      for (const node of nodes) node.scrollTop = 200;
      run(field);
      return nodes.map((node) => node.scrollTop - 200);
    };
    const low: [string, Box] = ['overflow-y: auto', LOW];

    it.each([
      ['under the lower edge: up to that edge', { top: 148, height: 36 }, 44],
      ['cut by the upper edge: down to it', { top: 90, height: 36 }, -10],
      ['whole: it stays', { top: 102, height: 36 }, 0],
      ['taller than it and filling it: it stays', { top: 95, height: 60 }, 0],
      ['taller than it, under its top: up to the top', { top: 110, height: 60 }, 10],
      ['taller than it, over its bottom: down to the bottom', { top: 60, height: 60 }, -20],
    ] as const)('%s', (_name, control, by) => {
      expect(moved([low], control)).toEqual([by]);
    });

    it.each([
      ['fits with its margins: the browser has scrolled it', [2, 2], 0],
      ['1px too tall with its top margin', [3, 2], 44],
      ['1px too tall with its bottom margin', [2, 3], 44],
    ] as const)('a control that %s', (_name, margins, by) => {
      expect(moved([low], { top: 148, height: 36 }, [...margins])).toEqual([by]);
    });

    it('measured inside the border', () => {
      expect(moved([['overflow-y: auto', { ...LOW, clientTop: 5, clientHeight: 38 }]], { top: 148, height: 36 })).toEqual([41]);
    });

    it('nested: only the container that is too low moves', () => {
      const inner: Box = { top: 60, height: 160, scrollHeight: 900 };
      expect(moved([low, ['overflow-y: auto', inner]], { top: 148, height: 36 })).toEqual([44, 0]);
    });
  });
});

describe('trackVisualViewport', () => {
  it('writes the new height before a listener attached earlier reads it, and stops when asked', () => {
    const vv = Object.assign(new EventTarget(), { offsetTop: 0, height: 800, scale: 1 });
    vi.stubGlobal('visualViewport', vv);
    const node = document.createElement('div');
    const read: string[] = [];
    vv.addEventListener('resize', () => read.push(node.style.getPropertyValue('--rop-vv-h')));
    const stop = trackVisualViewport(node);
    vv.height = 500;
    vv.dispatchEvent(new Event('resize'));
    expect(read).toEqual(['500px']);
    vv.offsetTop = 30;
    vv.dispatchEvent(new Event('scroll'));
    expect(node.style.getPropertyValue('--rop-vv-top')).toBe('30px');
    // Pinch-zoom lowers the visual viewport as the keyboard does: the scale tells them apart.
    vv.height = 250;
    vv.scale = 2;
    vv.dispatchEvent(new Event('resize'));
    stop();
    vv.height = 400;
    vv.offsetTop = 0;
    vv.scale = 1;
    vv.dispatchEvent(new Event('resize'));
    vv.dispatchEvent(new Event('scroll'));
    expect(node.style.cssText).toBe('--rop-vv-top: 30px; --rop-vv-h: 250px; --rop-vv-scale: 2;');
  });
});
