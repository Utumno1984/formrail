// Types of the part of scripts/perf-budget.mjs the e2e TypeScript reads (e2e/helpers/perf.ts: the console bounds and rules).
export const CONSOLE_TEXT_LIMIT: number;
export const CONSOLE_GROUP_LIMIT: number;
export function blocksGesture(entry: { type: string; text: string }): boolean;
export interface ConsoleLocation {
  url: string;
  lineNumber: number;
  columnNumber: number;
}
export const CLOCK_CONSOLE_CALL: Readonly<ConsoleLocation>;
export function fromClockTimer<T extends { type: string; text: string }>(entry: T, location: ConsoleLocation): T | (Omit<T, 'type'> & { type: 'pageerror' });
