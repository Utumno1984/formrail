import type { Locator } from '@playwright/test';

/** Waits for the end of the animations of an element: the panel of a menu comes up from under the screen. */
export const settle = async (element: Locator) =>
  void (await element.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)).then(() => undefined)));
