import { vi } from 'vitest';

/**
 * jsdom has no layout (every box is empty): puts the record links of a showcase list inside its table, so the focus can
 * go back to one (`RecordListView` gives it back only to a link with a part in view). `vi.restoreAllMocks` undoes it.
 */
export function linksInView(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('a[data-record-id]')) return new DOMRect(0, 50, 100, 20);
    return this.querySelector(':scope > table') ? new DOMRect(0, 0, 100, 600) : new DOMRect();
  });
}
