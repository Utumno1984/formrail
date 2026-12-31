import { useEffect } from 'react';
import { designWarn, logOnce } from '../internal/design-warn';

interface StatusChecks {
  /** A status on an `asChild` button: ignored. */
  ignored: boolean;
  /** A status on a text button that has no icon to put it in place of. */
  noIcon: boolean;
  /** `pending` and `disabled` together. */
  conflict: boolean;
  /** The plain-text label or `aria-label`, to name the button in the message. */
  name: string;
}

function useActionStatusWarningsDev({ ignored, noIcon, conflict, name }: StatusChecks) {
  useEffect(() => {
    if (ignored) logOnce('error', '[formrail] <Button asChild>: `actionStatus` is ignored. Only a <button> can show the status of its action.');
    if (noIcon) {
      designWarn(
        'action-icon',
        `<Button> "${name}" has \`actionStatus\` and no \`leadingIcon\` (an <svg>), so an empty space is kept before its label in every ` +
          "state. Give it an icon, and pass 'idle' (not undefined) between runs: without an icon, adding the prop changes the width.",
      );
    }
    if (conflict) {
      logOnce(
        'warn',
        '[formrail] <Button>: `disabled` with `actionStatus="pending"` loses the focus and hides the spinner. Pass `actionStatus` alone: ' +
          'it already ignores every activation while pending.',
      );
    }
  }, [ignored, noIcon, conflict, name]);
}

/** @internal The development messages about `actionStatus`, each once. A production build has none of them. */
export const useActionStatusWarnings: (checks: StatusChecks) => void =
  process.env.NODE_ENV !== 'production' ? useActionStatusWarningsDev : () => {};
