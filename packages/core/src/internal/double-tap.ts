// Internal: a control that puts something else under the finger (the days after a month, a panel over its field) gets the
// second tap of a double tap on what has just come. One rule for the Calendar and the sheet of the picking controls.

/** Two taps closer than this (ms) are a double tap, the usual double-click time of the systems. */
const DOUBLE_TAP_MS = 500;
/** ... and at most this far apart on each axis (CSS px): a tap farther away is a tap of its own, on what is under it. */
const DOUBLE_TAP_PX = 24;

/** When and where: of a click, of a press. */
export type Tap = Pick<MouseEvent, 'timeStamp' | 'clientX' | 'clientY'>;

/** Without coordinates (0, 0) it is made by a script or an assistive technology: never a second tap. */
export const isSecondTap = (first: Tap, { timeStamp, clientX: x, clientY: y }: Tap) =>
  !!(x || y) &&
  timeStamp - first.timeStamp < DOUBLE_TAP_MS &&
  Math.max(Math.abs(x - first.clientX), Math.abs(y - first.clientY)) <= DOUBLE_TAP_PX;
