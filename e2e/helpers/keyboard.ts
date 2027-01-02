import type { Page } from '@playwright/test';

/** A stand-in for the keyboard: it shrinks the visual viewport and, on iOS, moves it down the page (`offsetTop`). */
export async function stubKeyboard(page: Page) {
  await page.addInitScript(() => {
    const target = new EventTarget();
    let keyboard = 0;
    let offset = 0;
    const vv = Object.defineProperties(target, {
      offsetTop: { get: () => offset },
      offsetLeft: { value: 0 },
      pageTop: { value: 0 },
      pageLeft: { value: 0 },
      scale: { value: 1 },
      height: { get: () => window.innerHeight - keyboard },
      width: { get: () => window.innerWidth },
    });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    (window as unknown as { __setKeyboard: (px: number, top: number) => void }).__setKeyboard = (px, top) => {
      keyboard = px;
      offset = top;
      target.dispatchEvent(new Event('resize'));
      target.dispatchEvent(new Event('scroll'));
    };
  });
  return (px: number, top = 0) =>
    page.evaluate(([a, b]) => (window as unknown as { __setKeyboard: (px: number, top: number) => void }).__setKeyboard(a!, b!), [px, top]);
}
