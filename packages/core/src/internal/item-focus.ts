import type { KeyboardEvent, PointerEvent } from 'react';
import { isNavigationKey } from './keyboard-navigation';

// When the highlighted item of a menu or of a list shows the focus line (FOCUS_RING_ITEM): a key that moves the
// highlight turns it on, a move of the pointer turns it off. Set on the panel, without a render: React never writes this
// attribute, and a panel starts without it each time it opens.

/** Capture handlers of a panel whose items take the DOM focus (Menu, Select). */
export const itemFocusProps = {
  onPointerMoveCapture: (event: PointerEvent<HTMLElement>) => event.currentTarget.setAttribute('data-rop-pointer', ''),
  onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
    // A printable key too: typing moves the highlight to the item that starts with it.
    if (isNavigationKey(event.key) || event.key.length === 1) event.currentTarget.removeAttribute('data-rop-pointer');
  },
};
