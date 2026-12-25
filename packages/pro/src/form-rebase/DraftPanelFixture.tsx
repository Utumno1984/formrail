// Internal fixture for the drafts of `useFormRebase` (#1092) in a panel that `<Activity>` hides while the focus is in a
// field: the browsers fire `blur` after the hiding, which jsdom does not. Rendered by the internal story
// `HiddenPanelFixture` of `FormRebase.stories.tsx`, driven by `e2e/pro-form-rebase-drafts.spec.ts`.
import { Activity, useEffect, useState } from 'react';
import {
  Button,
  DatePicker,
  Field,
  NumberInput,
  ObjectPage,
  ObjectPageFooter,
  ObjectPageHeader,
  ObjectPageSection,
  ValidationProvider,
  useObjectPageForm,
  type IsoDate,
} from '@formrail/core';
import { RebaseNotice } from './RebaseNotice';
import { useFormRebase } from './use-form-rebase';

interface Line {
  id: string;
  qty: number | undefined;
}
interface Order {
  qty: number | undefined;
  due: IsoDate | null;
  lines: Line[];
}

const ORDER: Order = {
  qty: 10,
  due: '2026-01-10',
  lines: [
    { id: 'a', qty: 1 },
    { id: 'b', qty: 2 },
  ],
};
/** What another user saved: every field has a new value, and the rows have changed places. */
const UPDATE: Order = {
  qty: 20,
  due: '2026-02-20',
  lines: [
    { id: 'b', qty: 2 },
    { id: 'a', qty: 5 },
  ],
};
const NO_ERRORS = {};
const OPTIONS = { arrayIdKeys: { lines: 'id' } };

/** `onSave`: the panel in an `ObjectPage`, with its save bar; called with the values saved. */
export function DraftPanel({ onSave }: { onSave?: (values: Order) => void }) {
  const form = useObjectPageForm<Order>({ baseline: ORDER });
  const { rebase, applied, conflicts, acceptTheirs, keepMine, acceptAllTheirs, reportDraft } = useFormRebase(form, OPTIONS);
  const [hidden, setHidden] = useState(false);
  const [moved, setMoved] = useState(false);

  // From the keyboard, so that the focus stays in the field until the panel hides. F8: the panel; F9: the update; F10:
  // both at once; F7: hides the panel, which changes places with the content next to it in the same update.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F7' && event.key !== 'F8' && event.key !== 'F9' && event.key !== 'F10') return;
      event.preventDefault();
      if (event.key === 'F7') {
        setHidden(true);
        setMoved(true);
        return;
      }
      if (event.key !== 'F9') setHidden((now) => !now);
      if (event.key !== 'F8') rebase(UPDATE);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rebase]);

  const fields = (
    <Activity key="fields" mode={hidden ? 'hidden' : 'visible'}>
      <Field label="Quantity" name="qty">
        <NumberInput locale="en-US" value={form.values.qty} onValueChange={(qty) => form.setValue('qty', qty)} />
      </Field>
      <Field label="Due date" name="due">
        <DatePicker locale="en-US" value={form.values.due} onValueChange={(due) => form.setValue('due', due)} />
      </Field>
      {form.values.lines.map(({ id, qty }, index) => (
        <Field key={id} label={`Quantity of row ${id}`} name={`lines.${index}.qty`}>
          <NumberInput
            locale="en-US"
            value={qty}
            onValueChange={(next) => {
              const { lines } = form.getLatest().values;
              form.setValue('lines', lines.map((line) => (line.id === id ? { ...line, qty: next } : line)));
            }}
          />
        </Field>
      ))}
    </Activity>
  );
  const other = <p key="other">Next to the fields</p>;
  const panel = (
    <div style={{ display: 'grid', maxWidth: 520 }}>
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={reportDraft}>
        {moved ? [other, fields] : [fields, other]}
      </ValidationProvider>
      <RebaseNotice applied={applied} conflicts={conflicts} onAcceptTheirs={acceptTheirs} onKeepMine={keepMine} onAcceptAllTheirs={acceptAllTheirs} />
      {/* Always the last stop of Tab, so that every field has a next one: under Playwright, Firefox does not move the
          focus (and fires no `blur`) on Tab from the last tabbable element of the page. */}
      <button type="button">After the form</button>
    </div>
  );
  if (!onSave) return panel;
  const save = async (values: Order) => {
    onSave(values);
    return values;
  };
  return (
    <div style={{ height: 720 }}>
      <ObjectPage>
        <ObjectPageHeader title="Order" />
        <ObjectPageFooter visible={form.isDirty} label="Save actions">
          <Button variant="primary" onClick={() => void form.save(save)}>
            Save
          </Button>
        </ObjectPageFooter>
        <ObjectPageSection id="general" title="General">
          {panel}
        </ObjectPageSection>
      </ObjectPage>
    </div>
  );
}
