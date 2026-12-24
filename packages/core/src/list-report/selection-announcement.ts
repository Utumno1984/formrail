import { createContext } from 'react';

/**
 * @internal What the selection bar of `ListReportFrame` has the live region of its table say: a new object for each
 * use of "Select all N results", which toggles no checkbox (the header one was already checked), so nothing else says
 * the new count. `null` until the first use, and without the frame.
 */
export interface SelectionAnnouncement {
  /** The count of the bar after the action ("10,000 selected (9,975 on other pages)"). */
  text: string;
}

/** @internal Given by `ListReportFrame` around its table, read by the table's live region (`ListReportTableShell`). */
export const SelectionAnnouncementContext = /* @__PURE__ */ createContext<SelectionAnnouncement | null>(null);

/** The live region's text: the table's own, or the selection's when that is the newer of the two. */
export interface LiveText {
  said: SelectionAnnouncement | null;
  table: string;
  text: string;
}

/**
 * The next state of the live region: the newest of the two sources wins (a use of the action, or a change of state of
 * the table), the text is replaced, never queued. The same selection text twice in a row differs by a trailing
 * no-break space, so the region changes and is read again. `prev` itself when nothing changed.
 */
export function nextLiveText(prev: LiveText, said: SelectionAnnouncement | null, table: string): LiveText {
  if (prev.said === said && prev.table === table) return prev;
  if (said !== null && said !== prev.said) return { said, table, text: said.text === prev.text ? `${said.text}\u00a0` : said.text };
  return { said, table, text: table };
}

/** Whether two sets hold the same ids (a parent may hand a new set with the same ids at each render). */
export function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/**
 * What became of a use of "Select all N results", from the ids selected when it was used: a parent that controls the
 * selection may store it later, or never. `wait` while nothing changed, `say` once every result is selected, `drop` when
 * another selection came first.
 */
export function selectAllOutcome(before: ReadonlySet<string>, now: ReadonlySet<string>, allSelected: boolean): 'wait' | 'say' | 'drop' {
  if (sameIds(before, now)) return 'wait';
  return allSelected ? 'say' : 'drop';
}
