import { expect, type Locator, type Page } from '@playwright/test';

// What the specs of a field's focus line share (e2e/field-focus-inside.spec.ts, e2e/select-field-focus-inside.spec.ts).

/** The focus line of a field: on its border, inside the box (design principle 6). */
export const LINE = { style: 'solid', width: '2px', offset: '-2px' };

/** The outline an element, or its pseudo-element, draws, to compare with `LINE`. */
export const ringOf = (el: Locator, pseudo?: '::after') =>
  el.evaluate((node, part) => {
    const s = getComputedStyle(node, part);
    return { style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset };
  }, pseudo);

/** Keyboard modality first (so `:focus-visible` matches), then the focus on the element. */
export async function keyboardFocus(page: Page, target: Locator): Promise<void> {
  await page.keyboard.press('Shift');
  await target.focus();
  expect(await target.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
}

/** What a system colour computes to as an outline colour in this browser. */
export const systemColour = (page: Page, name: string) =>
  page.evaluate((colour) => {
    const probe = document.createElement('span');
    probe.style.outline = `2px solid ${colour}`;
    document.body.append(probe);
    const value = getComputedStyle(probe).outlineColor;
    probe.remove();
    return value;
  }, name);

/** Updates the args of the current story the way the Controls panel does (no remount). */
export const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
  page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: args });
  }, updatedArgs);
