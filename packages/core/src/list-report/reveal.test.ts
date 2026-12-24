import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealMessage } from './reveal';

// jsdom lays nothing out: a page that scrolls, on a screen 1000 wide and `screenHeight` tall, with every box given in the
// coordinates of the document. `scrollIntoView` does what a browser does for `block: 'nearest'`.
let screenHeight: number;
let page: number;
let left: number;
let boxes: Map<Element, { top: number; height: number }>;
let area: HTMLElement;
let box: HTMLElement;
let text: HTMLElement;
let button: HTMLElement;
const calls: { el: Element; options: unknown }[] = [];

beforeEach(() => {
  document.body.innerHTML =
    '<div id="root"><div id="area"><table><tbody><tr data-rop-state=""><td><div id="box"><p>No results</p><button>Clear filters</button></div></td></tr></tbody></table></div></div>';
  area = document.getElementById('area')!;
  box = document.getElementById('box')!;
  [text, button] = [box.querySelector('p')!, box.querySelector('button')!];
  screenHeight = 700;
  page = 0;
  left = 0;
  calls.length = 0;
  // The table 500 px down the page: 45 of header, then the 230 of the message, with its text and button in the middle.
  boxes = new Map<Element, { top: number; height: number }>([
    [area, { top: 500, height: 1200 }],
    [box, { top: 545, height: 230 }],
    [text, { top: 620, height: 20 }],
    [button, { top: 660, height: 32 }],
  ]);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockImplementation(() => screenHeight);
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
  // Not in jsdom.
  Object.defineProperty(document, 'scrollingElement', {
    configurable: true,
    value: {
      get scrollTop() {
        return page;
      },
      set scrollTop(y: number) {
        page = y;
      },
    },
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const { top, height } = boxes.get(this)!;
    return new DOMRect(left, top - page, 1000, height);
  });
  Element.prototype.scrollIntoView = function (this: Element, options) {
    calls.push({ el: this, options });
    const { top, bottom } = this.getBoundingClientRect();
    if ((top < 0 && bottom > screenHeight) || (top >= 0 && bottom <= screenHeight)) return;
    const [up, down] = [top, bottom - screenHeight];
    page += Math.abs(up) < Math.abs(down) ? up : down;
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
  delete (document as { scrollingElement?: unknown }).scrollingElement;
  document.body.innerHTML = '';
});

describe('revealMessage', () => {
  it('above the screen: down to the top of its box, by the least, at once', () => {
    page = 900;
    revealMessage(area);
    expect(page).toBe(545);
    for (const { options } of calls) expect(options).toEqual({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });

  it('under the fold: up to the bottom of its box', () => {
    screenHeight = 600;
    revealMessage(area);
    expect(page).toBe(175);
  });

  it('only the button, or only the text, out of view', () => {
    screenHeight = 670;
    revealMessage(area);
    expect(page).toBe(105);
    screenHeight = 700;
    page = 630;
    revealMessage(area);
    expect(page).toBe(545);
  });

  it('text and button in view: the page stays, with a part of the empty space cut above or below', () => {
    for (const [y, height] of [[610, 700], [0, 700]] as const) {
      page = y;
      screenHeight = height;
      revealMessage(area);
      expect(page).toBe(y);
    }
  });

  it('a screen shorter than the empty space still shows the text and the button', () => {
    screenHeight = 100;
    page = 900;
    revealMessage(area);
    expect(text.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(100);
  });

  it('the whole table off screen, above, below or sideways: the page stays', () => {
    for (const [y, x] of [[1700, 0], [0, 1000], [0, -1000]] as const) {
      page = y;
      left = x;
      // Sideways the message is under the fold, so only the side tells that nothing of the table is seen.
      screenHeight = 600;
      revealMessage(area);
      expect(page).toBe(y);
      expect(calls).toHaveLength(0);
    }
    left = 0;
    page = 0;
    screenHeight = 500;
    revealMessage(area);
    expect(calls).toHaveLength(0);
  });

  it('stops above the selection bar stuck to the bottom of the screen', () => {
    const bar = document.createElement('div');
    bar.setAttribute('data-rop-selection-bar', '');
    area.after(bar);
    bar.getBoundingClientRect = () => new DOMRect(0, screenHeight - 50, 1000, 50);
    revealMessage(area);
    expect(page).toBe(42);
    expect(button.getBoundingClientRect().bottom).toBe(650);
  });

  it('nothing to show, or a browser without `scrollIntoView`: nothing happens', () => {
    page = 900;
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    expect(() => revealMessage(area)).not.toThrow();
    box.replaceChildren();
    expect(() => revealMessage(area)).not.toThrow();
    box.remove();
    expect(() => revealMessage(area)).not.toThrow();
    expect(page).toBe(900);
  });
});
