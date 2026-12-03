// Story-only (#384): shared by the record-editing modules (sales orders, customers). Not exported by the package.
import type { CSSProperties, ReactNode } from 'react';

/**
 * The rest of the distance to the next Field once the help line has taken the room of the error line (#729): the
 * same bottom margin the Field gives itself with the reserved line, from the same token, so a Field with a help
 * keeps the rhythm of the others.
 */
const GAP_AFTER_HELP: CSSProperties = {
  marginBottom: 'calc(var(--space-rop-field-gap) - var(--text-rop-caption--line-height) - 0.5rem)',
};

/**
 * Story-only (#384): the props of a Field for the help an addon gives it. A help takes the room the Field reserves
 * for a one-line error (the same height: the gap and one caption line), so a help appearing or going away moves
 * nothing below the Field; with an error shown as well, the Field grows by the help line. Without the reserved line
 * the Field takes no distance to the next one either (`reserveMessageSpace={false}`), so the help brings it back.
 * No help: no prop at all (the Field exactly as without an addon).
 */
export function helpProps(
  fieldHelp: ((path: string) => ReactNode) | undefined,
  path: string,
): { help?: ReactNode; reserveMessageSpace?: boolean; style?: CSSProperties } {
  const help = fieldHelp?.(path);
  return help === undefined || help === null || help === false ? {} : { help, reserveMessageSpace: false, style: GAP_AFTER_HELP };
}
