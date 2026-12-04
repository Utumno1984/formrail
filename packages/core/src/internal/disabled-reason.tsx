// Internal: the parts shared by the controls that explain why they are disabled (`disabledReason`):
// Button, MenuItem, MenuLinkItem, TabsTrigger, AccordionItem and the List Report row actions.

/**
 * The reason when there is one, `undefined` when it counts as absent: anything that is not a string, and a blank
 * string (empty or whitespace only). The same "absent" rule as `ConfirmDialog`'s reason (spec §1.13.1), so
 * `blocked && reason` can be passed as is. The string is returned unchanged, not trimmed.
 */
export function presentReason(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** The ids, in order, as one `aria-describedby` value; `undefined` when there is none. */
export function joinIds(...ids: (string | null | undefined | false)[]): string | undefined {
  const all = ids.flatMap((id) => (typeof id === 'string' ? id.split(/\s+/) : [])).filter(Boolean);
  return all.length > 0 ? [...new Set(all)].join(' ') : undefined;
}

/**
 * The permanent accessible description of a control: the reason, in an element with the `hidden` attribute,
 * referenced by the control's `aria-describedby`. It has no box and is never part of an accessible name (not
 * even of the control it sits in), while a reference by id still reads it. The visible reason is the tooltip,
 * or the secondary text of a menu item.
 */
export function ReasonDescription({ id, children }: { id: string; children: string }) {
  return (
    <span id={id} hidden data-rop-disabled-reason="">
      {children}
    </span>
  );
}
