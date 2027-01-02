import { useEffect } from 'react';
import type { AsyncActionStatus } from '../async-action/async-action-status';
import { iconElement } from '../icon/Icon';
import { designWarn, logOnce } from '../internal/design-warn';
import type { ButtonProps } from './Button';

/** @internal Development only: the text a message names a button by, its label or its `aria-label`. */
export const buttonText = ({ children, 'aria-label': label }: ButtonProps): string =>
  [children].flat().filter((part) => typeof part === 'string' || typeof part === 'number').join('') || (label ?? '');

function useActionStatusWarningsDev(props: ButtonProps, status: AsyncActionStatus | undefined, unavailable: boolean) {
  const { asChild, disabled, leadingIcon, size } = props;
  const ignored = !!asChild && status !== undefined;
  const shown = !asChild && status !== undefined;
  const noIcon = shown && !size?.startsWith('icon-') && !iconElement(leadingIcon);
  const conflict = shown && status === 'pending' && !!disabled && !unavailable;
  const name = buttonText(props);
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
export const useActionStatusWarnings: typeof useActionStatusWarningsDev =
  process.env.NODE_ENV !== 'production' ? useActionStatusWarningsDev : () => {};
