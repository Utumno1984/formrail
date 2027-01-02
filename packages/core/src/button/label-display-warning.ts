import { useEffect } from 'react';
import { logOnce } from '../internal/design-warn';
import { buttonText } from './action-status-warnings';
import type { ButtonProps } from './Button';

function useLabelDisplayWarningDev(props: ButtonProps, ignored: boolean) {
  const name = buttonText(props);
  useEffect(() => {
    if (!ignored) return;
    logOnce(
      'warn',
      `[formrail] <Button> "${name}": \`labelDisplay="auto"\` is ignored and the text stays in view. It needs a \`leadingIcon\`, a label in ` +
        'plain text (a string, not an element or a translation component), a size `sm`, `md` or `lg`, and no `asChild`.',
    );
  }, [ignored, name]);
}

/** @internal The development message about a `labelDisplay` that cannot apply, once. A production build has none. */
export const useLabelDisplayWarning: typeof useLabelDisplayWarningDev =
  process.env.NODE_ENV !== 'production' ? useLabelDisplayWarningDev : () => {};
