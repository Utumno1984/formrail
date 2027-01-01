// Internal: the development warnings about design defects that the library can detect in code, e.g. a
// disabled action shown with no reason. One shared entry point, so every warning has the same stable
// prefix and rule id (`[formrail] design: <rule>`): tests, and later the story guard, key on them.
// Development only: in production nothing is checked and nothing is logged.
import { createContext } from 'react';

/**
 * The rule ids, a stable contract (keep them when the wording of a message changes):
 * - `disabled-reason`: a disabled action with no reason (`disabledReason`), so the user cannot tell why it is
 *   unavailable.
 * - `single-primary`: more than one primary action in the same group of actions.
 * - `action-icon`: an action with a status (`actionStatus`) and no icon for the status to take the place of.
 */
export type DesignRule = 'disabled-reason' | 'single-primary' | 'action-icon';

const emitted = new Set<string>();

/**
 * Development only: `console.warn` of `[formrail] design: <rule>: <message>`, once per distinct message for the
 * life of the page (a menu that is opened again, or a hundred rows with the same disabled action, warn once).
 * Silent in production.
 */
export function designWarn(rule: DesignRule, message: string): void {
  if (process.env.NODE_ENV !== 'production') logOnce('warn', `[formrail] design: ${rule}: ${message}`);
}

/** Development only: logs `text` once for the life of the page, also in StrictMode. For a message that is not a design rule. */
export function logOnce(level: 'warn' | 'error', text: string): void {
  if (process.env.NODE_ENV === 'production' || emitted.has(text)) return;
  emitted.add(text);
  console[level](text);
}

/** Tests only: forget the warnings already emitted, so the next test sees its own. */
export function resetDesignWarnings(): void {
  emitted.clear();
}

/**
 * `true` inside a part of the library that reports the `disabled-reason` rule itself, for the whole thing it
 * renders (the row actions of a List Report warn once per action, not again for each of their menu items).
 */
export const DisabledReasonReported = /* @__PURE__ */ createContext(false);

/** The text a warning names a control by: its trimmed text content, at most 60 characters. */
export function controlText(node: Element | null | undefined): string {
  const text = (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}
