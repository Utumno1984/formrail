// #1099: the contract of where `className` and `style` go, one row per exported component. The core's rows are
// `src/internal/class-name-placement.test.tsx`, Pro's `packages/pro/src/class-name-placement.test.tsx`; both run the
// checks below (Pro reads the core, never the other way round).
import { render } from '@testing-library/react';
import type { CSSProperties, ReactElement } from 'react';
import { expect } from 'vitest';
import type { HostClassFamily } from '../src/internal/margin-classes';

/** A class no component has: it shows where the consumer's other classes go. */
export const PROBE_CLASS = 'probe-class';
/** One probe of each family a control can send to its root, keyed by family. */
export const FAMILY_PROBES: Record<HostClassFamily, string> = { margin: 'm-[3px]', width: 'w-[7px]', placement: 'self-end' };
/** A custom property no component sets: it shows where `style` goes. */
export const PROBE_STYLE = '--probe-style';

/** What a row renders the component with: every probe in `className`, the probe property in `style`. */
export interface Probe {
  className: string;
  style: CSSProperties;
}

export interface PlacementRow {
  /** The component with the probe (spread `className` and `style`, or pass them one by one). */
  render: (probe: Probe) => ReactElement;
  /** The element `className` and `style` document: found by its role or its place, never by a prop that travels with them. */
  target: () => Element;
  /**
   * The root of an inner-target component: the element that takes the families of `split`. Omitted: a host row, where
   * the target is the root and takes every class.
   */
  host?: () => Element;
  /** The families that go on `host` instead of the target. */
  split?: readonly HostClassFamily[];
  /** Why the component takes no `style` (its props are not HTML attributes): the row then renders and checks none. */
  noStyle?: string;
}

/** A row that a later part of the work completes: listed, so the completeness check counts it, but not run yet. */
export interface TodoRow {
  todo: string;
}

export type PlacementEntry = PlacementRow | TodoRow;

export const isTodo = (entry: PlacementEntry): entry is TodoRow => 'todo' in entry;

/** The elements of the document that carry `name` in their class list. */
const withClass = (name: string) => Array.from(document.querySelectorAll('*')).filter((el) => el.classList.contains(name));

/** The elements of the document whose inline style sets the probe property. */
const withStyle = () =>
  Array.from(document.querySelectorAll<HTMLElement | SVGElement>('[style]')).filter((el) => el.style.getPropertyValue(PROBE_STYLE) === '1');

/**
 * Renders a row and checks it: the probe class and `style` reach the target only; each family probe reaches the host
 * only when the row splits that family, else the target only.
 */
export function checkPlacement(name: string, row: PlacementRow): void {
  const families = Object.keys(FAMILY_PROBES) as HostClassFamily[];
  const className = [PROBE_CLASS, ...families.map((family) => FAMILY_PROBES[family])].join(' ');
  const style = row.noStyle ? {} : ({ [PROBE_STYLE]: '1' } as CSSProperties);
  const { unmount } = render(row.render({ className, style }));
  try {
    const target = row.target();
    const host = row.host?.() ?? target;
    if (row.split?.length) expect(host, `${name}: a split row names a host other than its target`).not.toBe(target);
    expect(withClass(PROBE_CLASS), `${name}: className`).toEqual([target]);
    expect(withStyle(), `${name}: style follows className`).toEqual(row.noStyle ? [] : [target]);
    for (const family of families) {
      const expected = row.split?.includes(family) ? host : target;
      expect(withClass(FAMILY_PROBES[family]), `${name}: ${family} class ${FAMILY_PROBES[family]}`).toEqual([expected]);
    }
  } finally {
    unmount();
  }
}

/**
 * Every runtime export of a package is a row or an exclusion with a reason, and nothing else is listed: a new
 * component fails here until it gets its row.
 */
export function checkCompleteness(
  exports: Record<string, unknown>,
  rows: Record<string, PlacementEntry>,
  exclusions: Record<string, string>,
): void {
  const listed = [...Object.keys(rows), ...Object.keys(exclusions)];
  expect(Object.keys(rows).filter((name) => name in exclusions), 'both a row and an exclusion').toEqual([]);
  expect(Object.keys(exports).filter((name) => !listed.includes(name)).sort(), 'exports with no row and no exclusion').toEqual([]);
  expect(listed.filter((name) => !(name in exports)).sort(), 'rows or exclusions of no export').toEqual([]);
  expect(Object.entries(exclusions).filter(([, reason]) => !reason.trim()), 'exclusions with no reason').toEqual([]);
}
