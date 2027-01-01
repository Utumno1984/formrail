import { useEffect, useRef } from 'react';
import { iconElement } from '../icon/Icon';
import { logOnce } from '../internal/design-warn';
import { buttonText } from './action-status-warnings';
import type { ButtonProps } from './Button';

function useToggleWarningsDev(props: ButtonProps, toggle: boolean, on: boolean) {
  const { pressed, pressedIcon, leadingIcon, size, variant } = props;
  // Given and not a toggle: with `asChild`.
  const ignored = typeof pressed === 'boolean' && !toggle;
  const filled = toggle && (variant === 'primary' || variant === 'danger') ? variant : undefined;
  const noIcon = toggle && !!pressedIcon && !size?.startsWith('icon-') && !iconElement(leadingIcon);
  const text = buttonText(props);
  const name = props['aria-label']?.trim() || text;
  useEffect(() => {
    if (ignored) logOnce('error', '[formrail] <Button asChild>: `pressed` is ignored. A link has no pressed state: use a <button>, or `aria-current` on the link.');
    if (filled) {
      logOnce(
        'warn',
        `[formrail] <Button variant="${filled}"> "${name}" has \`pressed\`: a filled button is the action of its block, and its pressed fill is close ` +
          'to the one at rest. Use `secondary` or `ghost` for a toggle.',
      );
    }
    if (noIcon) {
      logOnce(
        'warn',
        `[formrail] <Button> "${name}" has \`pressedIcon\` and no \`leadingIcon\` (an <svg>) for it to take the place of, so its width changes ` +
          'when it is pressed. Give it both.',
      );
    }
  }, [ignored, filled, noIcon, name]);

  // The last committed pair. One message per button, whatever the two labels are.
  const last = useRef<{ name: string; on: boolean } | undefined>(undefined);
  const warned = useRef(false);
  useEffect(() => {
    const before = last.current;
    last.current = toggle ? { name, on } : undefined;
    if (!toggle || !before || warned.current || before.name === name || before.on === on) return;
    warned.current = true;
    logOnce(
      'warn',
      `[formrail] <Button> "${before.name}" became "${name}" as \`pressed\` changed. The state is already announced, so a new name says it ` +
        'twice, or says the opposite: keep one name, or drop `pressed` and change the name alone. If this is the button of another record, give it a `key` of its own.',
    );
  }, [toggle, name, on]);
}

/** @internal The development messages about `pressed`, each once. A production build has none of them. */
export const useToggleWarnings: typeof useToggleWarningsDev = process.env.NODE_ENV !== 'production' ? useToggleWarningsDev : () => {};
