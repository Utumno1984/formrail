import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #729: the 44px step between stacked Fields holds in the stories that lay Fields out in grids, groups or
// sections, not only in a plain column. Between two Fields stacked one under the other (nothing in between):
//   bottom of the Field's box (its reserved error line or last message included) -> next label   20px
//   bottom of the control -> next label, for a Field with no message                             44px
// A wrapper or a container gap that adds to the Field's own distance (a double gap), or a Field that is the last
// child of its own wrapper (no distance at all), breaks one of the two.
const FIELD_GAP = 20;
const STEP = 44;

interface Pair {
  name: string;
  next: string;
  gap: number;
  step: number | null;
}

const pairs = (page: Page) =>
  page.evaluate(() => {
    const r = (el: Element) => el.getBoundingClientRect();
    const fields = Array.from(document.querySelectorAll('[data-field-error-slot]'))
      .map((s) => s.parentElement as HTMLElement)
      .filter((f) => r(f).height > 0 && f.className.includes('--space-rop-field-gap'));
    const out: { name: string; next: string; gap: number; step: number | null }[] = [];
    for (const f of fields) {
      const fb = r(f);
      let next: HTMLElement | null = null;
      for (const g of fields) {
        const gb = r(g);
        if (g === f || gb.top < fb.bottom - 1 || gb.left >= fb.right || gb.right <= fb.left) continue;
        if (!next || gb.top < r(next).top) next = g;
      }
      if (!next) continue;
      const nb = r(next);
      // Only Fields stacked with nothing in between (not a section heading, a button, a bordered box).
      const between = Array.from(document.querySelectorAll('body *')).some((el) => {
        if (f.contains(el) || next!.contains(el) || el.contains(f)) return false;
        const b = r(el);
        if (b.height === 0 || b.width === 0 || b.top < fb.bottom - 0.5 || b.bottom > nb.top + 0.5 || b.left >= fb.right || b.right <= fb.left)
          return false;
        const cs = getComputedStyle(el);
        const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
        return text || /^(INPUT|BUTTON|SELECT|TEXTAREA|HR|IMG|svg)$/.test(el.tagName) || cs.borderTopWidth !== '0px' || cs.borderBottomWidth !== '0px';
      });
      if (between) continue;
      const messages = f.querySelectorAll('[id$="-error"], [id$="-reason"], [id$="-help"]');
      const label = f.querySelector(':scope > label')!;
      const slot = f.querySelector(':scope > [data-field-error-slot]')!;
      // The control: every child between the label and the error slot.
      const controls = Array.from(f.children).filter((c) => c !== label && c !== slot && !c.matches('[id$="-reason"], [id$="-help"]'));
      const controlBottom = Math.max(...controls.map((c) => r(c).bottom));
      out.push({
        name: label.textContent!.trim(),
        next: next.querySelector(':scope > label')!.textContent!.trim(),
        gap: Math.round((nb.top - fb.bottom) * 10) / 10,
        step: messages.length === 0 ? Math.round((nb.top - controlBottom) * 10) / 10 : null,
      });
    }
    return out;
  }) as Promise<Pair[]>;

// The last value: the story has Fields with no message (every FileUpload of "Field states" shows its state reason).
for (const [story, minPairs, withPlain] of [
  ['forms-numberinput--states', 10, true],
  ['forms-datepicker--locales', 7, true],
  ['forms-fileupload--field-states', 5, false],
  ['floorplans-object-page-layout--edit-and-save', 3, true],
] as const) {
  for (const width of [375, 1280]) {
    test(`${story} at ${width}px: 20px under every Field, a 44px step with no message`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoStory(page, story);
      const found = await pairs(page);
      expect(found.length).toBeGreaterThanOrEqual(minPairs);
      for (const p of found) expect(p.gap, `${p.name} -> ${p.next}`).toBeCloseTo(FIELD_GAP, 0);
      const plain = found.filter((p) => p.step !== null);
      expect(plain.length > 0).toBe(withPlain);
      for (const p of plain) expect(p.step, `${p.name} -> ${p.next}`).toBeCloseTo(STEP, 0);
    });
  }
}
