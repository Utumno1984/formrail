/**
 * Where an asynchronous action stands: `idle` (not running), `pending` (running), or how its last run ended: `success`,
 * `error`, `partial` (done in part).
 */
export type AsyncActionStatus = 'idle' | 'pending' | 'success' | 'error' | 'partial';

/** @internal The status when it is one, `undefined` for anything else (`null`, an unknown word from JavaScript): the prop is absent. */
export function presentStatus(value: unknown): AsyncActionStatus | undefined {
  return typeof value === 'string' && /^(idle|pending|success|error|partial)$/.test(value) ? (value as AsyncActionStatus) : undefined;
}
