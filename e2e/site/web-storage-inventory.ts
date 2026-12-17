// What the component documentation keeps in the browser (ticket #1028), as observed on the built site. The privacy
// notice (site-root/privacy.html, "What the component documentation keeps in your browser") describes every category;
// web-storage.spec.ts fails when the documentation writes a key that is not here, or no longer writes one that is.

export type Area = 'local' | 'session';
export type Build = 'storybook' | 'pro';

export interface InventoryEntry {
  area: Area;
  /** An exact key, or the fixed beginning of the keys with a variable part (see `matches`). */
  key?: string;
  prefix?: string;
  /** The words of the notice for it: the <strong> of its list item. One item can cover two entries. */
  category: string;
  /** `load`: when a documentation page opens, with no action. `action`: after an action, or by a story's play function. */
  writtenOn: 'load' | 'action';
  builds: Build[];
  /** False while no build writes it: `ticket` is the one that will, and that adds its steps to the tour. */
  observed: boolean;
  ticket?: number;
}

export const INVENTORY: InventoryEntry[] = [
  { area: 'local', key: '@storybook/manager/store', category: 'Interface settings', writtenOn: 'load', builds: ['storybook', 'pro'], observed: true },
  { area: 'session', key: '@storybook/manager/store', category: 'Interface settings', writtenOn: 'action', builds: ['storybook', 'pro'], observed: true },
  { area: 'local', key: 'lastViewedStoryIds', category: 'Pages viewed', writtenOn: 'load', builds: ['storybook', 'pro'], observed: true },
  { area: 'session', prefix: 'rop:list-report-scroll:', category: 'List position', writtenOn: 'action', builds: ['storybook', 'pro'], observed: true },
  { area: 'local', prefix: 'formrail.theme-builder.', category: 'Theme Builder', writtenOn: 'action', builds: ['storybook'], observed: false, ticket: 1025 },
];

/**
 * Written and removed at once, in both areas, by the store2 library of Storybook to see whether the storage works. It
 * is never kept, so it is not in the notice; the tour checks that it is gone.
 */
export const TRANSIENT_KEY = '__store2_test';

/** The entry that declares a key written in `area` by `build`, if any. */
export function declaredBy(area: Area, key: string, build: Build): InventoryEntry | undefined {
  return INVENTORY.find(
    (e) => e.area === area && e.builds.includes(build) && (e.key !== undefined ? key === e.key : key.startsWith(e.prefix!)),
  );
}
