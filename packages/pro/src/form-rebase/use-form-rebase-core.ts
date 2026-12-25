// `useFormRebase` of the main entry `@formrail/pro`: the engine hook of `./use-form-rebase` typed for core's
// `useObjectPageForm` form, as it was before the engine entry existed (#489), so the public signature of the
// main entry does not change. `@formrail/pro/engine` exports the engine hook itself (any `RebaseFormBinding`).
// Its TSDoc is the same text as the engine hook's (`test/public-api.test.tsx` keeps the two in sync).
import type { UseObjectPageFormReturn } from '@formrail/core';
import type { UseFormRebaseOptions, UseFormRebaseReturn } from './types';
// Through the engine entry, so the build imports it from `dist/engine.*` (see tsup.config.ts).
import { useFormRebase as useBindingRebase } from '../engine';

/**
 * Applies the merge of `computeRebase` to a form of core's `useObjectPageForm`, through its public
 * API only (`baseline`, `values`, `isSaving`, `saveError`, `reset`, `setValues`). The hook of
 * `@formrail/pro` takes that form; the same hook of `@formrail/pro/engine` takes any form that keeps the
 * contract of `RebaseFormBinding` (all this hook reads): core's form as is, or a binding of another form
 * library, with no core package installed.
 *
 * **Applying a rebase**: in a layout effect after the render in which `rebase(incoming)` is called,
 * with the `baseline` and `values` of that render: `form.reset(incoming)` then
 * `form.setValues(merged)`, in one batch, in the same task as that render (a passive effect could run
 * after a keystroke the render did not see, and the merge would drop it), so no render ever shows `values === incoming` in between (`isDirty` and the footer
 * do not flicker). The form is dirty after it only when user edits are left against `incoming`.
 * `reset` clears `fieldErrors`, `formErrors` and `saveError`: validation runs again at the next
 * save. A top-level key cannot be removed through `setValues`; the core API never removes one
 * either, so a merge never needs to.
 *
 * **Text the form does not hold yet** (a control that commits on blur, such as core's `NumberInput` and `DatePicker`:
 * a text being typed, or one that was committed and not accepted): the merge does not see it. Applying a rebase does
 * not change `resetCount`, so a control with `key={form.resetCount}` stays mounted, and an update of another field
 * leaves its focus and its text alone. Pass `reportDraft` as `onDraft` of core's `ValidationProvider`: every Field
 * below it with a `name` forwards the drafts of its control (core's `NumberInput` and `DatePicker` report theirs, a
 * control of your own reports through the Field's `reportDraft`). A form that shows its errors by other means passes a
 * stable empty `fieldErrors`, never an inline `{}`, which would render every Field again:
 *
 * ```tsx
 * const NO_ERRORS = {}; // module scope
 * <ValidationProvider fieldErrors={NO_ERRORS} onDraft={rebase.reportDraft}>…</ValidationProvider>
 * ```
 *
 * An update of the same field, with the key or without it:
 * - a text being typed, with its drafts reported, and no edit of that field in the form: the server value becomes the
 *   form's, listed in `applied` at once (a `RebaseNotice` shows it while the user types), and the text stays. The field
 *   is watched: when the committed value reaches the form and differs from the server's (`isEqual` applies), the field
 *   leaves `applied` and becomes a conflict, with `base` the value before the first update during the draft, `mine`
 *   the committed value (the empty value, for a text that is not accepted) and `theirs` the latest server value. A
 *   commit equal to the server value gives none. The committed value may reach the form after the commit (a parent
 *   that applies it in a transition), and an update between the two is watched too. A value the form holds but React
 *   has not rendered yet when the update comes is merged as an edit of the user (`getLatest` of the form, see
 *   `RebaseFormBinding`): a conflict when it differs. The watch ends with no conflict
 *   when the draft is cancelled and a new one starts, on a successful save, and on a reset or a rehydration. Not at that
 *   new draft when an update emptied the field during the cancelled one (or changed a field whose value is an object):
 *   a refused text may still be on screen, where nothing tells what the server did, so the next change is compared,
 *   also a step or a calendar pick. A value with the same content, written by the app (an array or an object computed
 *   again), does not end it. A panel hidden by `<Activity>` keeps the text, and its control reports `'resume'`
 *   when shown again: the field is still watched, and an update that comes while it is hidden is watched too (an
 *   unmount loses the text, and the next draft is a new one). Hidden with the focus in the field, there are two orders,
 *   and an update gives the same conflict in both. The browser fires `blur` after the hiding: the control, whose draft has ended with a
 *   `'cancel'`, commits its text, which is compared as any commit (`'commit'` after `'cancel'`). Or it takes the focus
 *   with no `blur` (the update moves the row of the field first): the text waits, and core's controls commit it as soon
 *   as the panel is shown again without the focus in the field (`'resume'`, then `'commit'`), so a save from then on
 *   has the value on screen. They differ after a reset or another record loaded while the panel is hidden: in the first
 *   order it replaces the committed text, in the second the text waits and is then committed over it, with no conflict
 *   (the reset has ended the watch, and the reports do not tell one from the other). With `key={form.resetCount}` the
 *   text goes. A value written by your own code, with no reset, is overwritten too, with or without the key. A commit that the parent does not apply leaves the
 *   field watched until then: the next change of the field, by code too, is compared, since a save would overwrite
 *   the server value with it. That holds for a new draft also when the field showed the server value before the user
 *   typed it: the reports do not tell whether it did, and in doubt the hook opens a conflict (one click too many,
 *   never an overwrite in silence). Of two commits both on their way, the first value that reaches the form ends the
 *   wait: apply them in order;
 * - the same with no reports (no `onDraft`, or a control that does not report): the text stays, and when the user
 *   leaves the field, the value of that text (empty, when it is not accepted) replaces the server's **with no
 *   conflict**. This holds for `DatePicker` as for `NumberInput`, since both keep a draft until the user leaves the
 *   field: pass `onDraft`. (Hidden, and shown again without the focus, core's controls drop that text instead: the
 *   server's value shows);
 * - a text being typed, and an edit of that field in the form: the server value is merged with the edit (a conflict,
 *   unless the two are equal), and the text stays;
 * - a text that was not accepted, on a field saved with the empty value of the control (`undefined` for a
 *   `NumberInput`, `null` for a `DatePicker`): the form holds no edit, and the field shows the server value (listed in
 *   `applied`). Another empty value (a `NumberInput` saved as `null`, a field the record does not have) differs from
 *   the one the control gives: the form holds an edit, as in the next case;
 * - a text that was not accepted, on a field saved with a value: the empty value the form holds is an edit, so a
 *   conflict. The text stays, and `acceptTheirs` shows the server value;
 * - the same, and the update empties the field too: the form and the server agree on the empty value, so there is no
 *   conflict and nothing to watch, also for the next value the user commits. The text stays, and nothing on screen tells
 *   that the server's value is empty too (the same update before the user leaves the field is watched, as above).
 *
 * Save pressed while the user types in a watched field: the blur commits first, so the field becomes a conflict, and
 * the save keeps the user's value as for any open conflict (it is never blocked, and its success closes the
 * conflicts); Enter in a `<form onSubmit>` does the same. The update was in `applied` while the user typed. In an
 * array with an `arrayIdKeys` entry the watch follows the item by id, so an update that moves the row keeps it on that
 * row (a Field whose `name` follows the row reports from its new path); a commit reported from the path where the draft
 * started, now another item (rows keyed by index), ends the watch with no conflict, and so does the removal of the
 * row. With rows keyed by index and several drafts open at once (a hidden panel keeps them), rows that change places
 * may leave a watch on an item whose draft has ended, and its next edit is then a conflict: key the rows by id. In an
 * array that the merge takes as one value (no `arrayIdKeys` entry, an item without id, a duplicate id), the watch and
 * its conflict are on the whole array, and so is the wait for a commit: one that lands in a row ends the wait for that of
 * another row which the parent did not apply.
 *
 * One exception: when the form holds an empty value and the server's is empty too (`undefined`, `null`, or a field the
 * server removed), the control sees no change. The text stays, with or without a conflict, also after `acceptTheirs`
 * and also on a form that is then clean. With the key, a discard (`form.reset()`) drops it.
 *
 * A message kept from `onInvalidInput` is the consumer's, and neither an update nor a discard clears it by itself.
 * Keep it in the component that takes the key, so that a discard drops it with the text, and clear it when the value
 * is no longer empty: `if (message !== null && value != null) setMessage(null)` in the render. To hide it there is
 * not enough: it would come back when the server empties the field. The cases without an update are on
 * `onInvalidInput`.
 *
 * `acceptTheirs` of a conflict on the whole record (its `path` is `''`: a record that is not a plain object) is a
 * discard of the draft, and adds one to `resetCount`; it is ignored while the form is saving.
 *
 * **During a save** (`form.isSaving`): the rebase is queued (only the latest `incoming`),
 * `isPending` is `true`, and it is applied when the save settles, against the baseline the save
 * left (the one returned by the handler on success, the unchanged one on failure). A `reset`
 * during a save would win over the save, so it is never called then.
 *
 * **Conflict lifecycle**: a conflict stays open until the user's value and the server's agree:
 * until `acceptTheirs`/`keepMine`/`acceptAllTheirs`, until the user brings the field to the server
 * value by hand (it closes by itself and does not reopen), or until a later rebase brings the server
 * to the user's value. A save that succeeds closes them all (the user's values were saved: conflicts
 * and `applied` are cleared, the save is never blocked), and so does a reset of the form by the
 * consumer (`reset()`, `reset(newBaseline)`, a rehydration: conflicts and `applied` are cleared). A
 * `reset()` on a form that is already clean changes nothing observable and keeps `applied`.
 *
 * **Several rebases in a row**: the open conflicts accumulate. A new rebase keeps every open
 * conflict on a field it does not change (Save would still overwrite the server's value there), and
 * merges the fields it changes against the previous version: on a field of an open conflict, still
 * one conflict, with `theirs` the new server value and `base` the value it replaced; none when the
 * server now holds the user's value. A server that goes back to an older value does not close a
 * conflict. There is one conflict per field (items of id-keyed arrays by id), in the order of the
 * form whatever the order in which the rebases arrive; `path` and labels are those of the last
 * rebase, and a conflict on a field covers the conflicts nested in it. `applied` does not
 * accumulate: it lists the changes of the last rebase only.
 *
 * ```ts
 * // The user changed Number from 'A-1' to 'A-2'; `saved` is the record the form was loaded with.
 * rebase({ ...saved, number: 'A-3' });             // conflicts: Number (base 'A-1', theirs 'A-3')
 * rebase({ ...saved, number: 'A-3', amount: 50 }); // conflicts: Number, still open; applied: Amount
 * rebase({ ...saved, number: 'A-4', amount: 50 }); // conflicts: Number (base 'A-3', theirs 'A-4'); applied: none
 * rebase({ ...saved, number: 'A-2', amount: 50 }); // conflicts: none (the server has the user's value)
 * ```
 *
 * `path` and `mine` of a conflict are those computed by the rebase; `acceptTheirs`/`keepMine`
 * take that `path`. Items of id-keyed arrays are found again by id, so a later reorder by the user
 * does not break the resolution. `acceptTheirs` on a top-level key the server removed goes through
 * `reset(baseline)` + `setValues` (the only way to remove a top-level key) and is ignored while
 * the form is saving.
 *
 * `options` are read when a rebase is applied or a conflict is checked: inline literals are fine. Except
 * `itemLabel`, also compared by identity to name the open conflicts (see `UseFormRebaseOptions.itemLabel`): pass a
 * stable function. SSR-safe: no access to `window`/`document`.
 */
export function useFormRebase<Values extends object>(
  form: UseObjectPageFormReturn<Values>,
  options?: UseFormRebaseOptions<Values>,
): UseFormRebaseReturn<Values> {
  return useBindingRebase(form, options);
}
