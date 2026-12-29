import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import { useConfirmDialog, type ConfirmOptions } from '../confirm-dialog/use-confirm-dialog';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { RECORD_STATUS_LABEL, RECORD_STATUS_TONE, getRecordDetail } from '../internal/demo-data';
import { storyControls } from '../internal/story-docs';
import { StatusBadge } from '../status-badge/StatusBadge';
import { ObjectPage } from './ObjectPage';
import { ObjectPageFooter } from './ObjectPageFooter';
import { ObjectPageHeader } from './ObjectPageHeader';
import { ObjectPageSection } from './ObjectPageSection';
import { useObjectPageForm } from './use-object-page-form';

// A record that can be both edited and approved (ticket #1201). Its own file, after `EditAndSave` in the page: its
// Controls and Actions are those of the two sets of actions, not the layout Playground's.

const RECORD = getRecordDetail('rec-42');

const BASELINE = {
  name: RECORD.name,
  ownerName: RECORD.ownerName,
  dueOn: RECORD.dueOn ?? '',
  reference: RECORD.details.reference,
  notes: RECORD.details.notes ?? '',
};
type RecordValues = typeof BASELINE;

const SAVE_ERROR = 'The changes could not be saved. Try again.';
const EDITING_REASON = 'The record is already being edited: save or cancel the changes first.';
const BLOCKED_REASON = 'Only the owner of the record can approve it.';
// Neither decision can be undone, so each one is confirmed. "Cancel" has the first focus in both: a key pressed twice
// on the button of the footer does not confirm.
const DECISIONS = {
  approve: {
    title: 'Approve this record?',
    description: 'The owner is notified at once. This cannot be undone.',
    confirmLabel: 'Approve record',
    tone: 'default',
    initialFocus: 'cancel',
  },
  reject: {
    title: 'Reject this record?',
    description: 'The owner is notified at once. This cannot be undone.',
    confirmLabel: 'Reject record',
    tone: 'danger',
  },
} satisfies Record<string, ConfirmOptions>;
type Decision = keyof typeof DECISIONS;
const OUTCOMES = {
  approve: { label: 'Approved', tone: 'success', reason: 'The record has been approved: it can no longer be edited.' },
  reject: { label: 'Rejected', tone: 'error', reason: 'The record has been rejected: it can no longer be edited.' },
} as const;

interface EditOrApproveArgs {
  title: string;
  approvalBlocked: boolean;
  saveOutcome: 'success' | 'error';
  saveDelay: number;
  onApprove: () => void;
  onReject: () => void;
  onSave: (values: RecordValues) => void;
}

const meta: Meta<EditOrApproveArgs> = {
  title: 'Floorplans/Object Page/Layout',
  parameters: { layout: 'fullscreen' },
};

export default meta;

const errorText = (error: unknown) => (error === null ? undefined : error instanceof Error ? error.message : String(error));

// Outside `render`: a new argument from the Controls must not mount the page again and drop the edit.
function EditOrApproveDemo({ title, approvalBlocked, saveOutcome, saveDelay, onApprove, onReject, onSave }: EditOrApproveArgs) {
  const form = useObjectPageForm({ baseline: BASELINE });
  const [confirm, confirmDialog] = useConfirmDialog();
  const [editing, setEditing] = useState(false);
  // `confirmed`: the decision is taken. `decision`: the page shows it, once the question has gone.
  const confirmed = useRef<Decision | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [answered, setAnswered] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const text = (name: keyof RecordValues, label: string, ref?: typeof firstFieldRef) => (
    <Field label={label} name={name}>
      <Input ref={ref} readOnly={!editing} value={form.values[name]} onChange={(event) => form.setValue(name, event.target.value)} />
    </Field>
  );
  // `flushSync`: the control that takes the focus is already in its new state (the field editable, so a phone opens
  // its keyboard; "Edit" available, so its reason does not show).
  const enterEditing = () => {
    if (confirmed.current) return;
    flushSync(() => setEditing(true));
    firstFieldRef.current?.focus();
  };
  // The buttons of the bar go away with the edit, and the focus with them: it goes to "Edit". A focus elsewhere (on a
  // field, during a save) stays where the user put it.
  const leaveEditing = () => {
    flushSync(() => setEditing(false));
    if (!document.activeElement || document.activeElement === document.body) editRef.current?.focus();
  };
  const decide = async (choice: Decision, button: HTMLElement) => {
    if (confirmed.current) return;
    // The question gives the focus back to the button that opened it, and Safari does not focus a pressed button.
    button.focus({ preventScroll: true });
    if (!(await confirm(DECISIONS[choice]))) return;
    confirmed.current = choice;
    setAnswered(true);
    if (choice === 'approve') onApprove();
    else onReject();
  };
  // The bar hides only once the question has gone and given the focus back to its button: hiding, the bar moves it to
  // the title. Hidden any sooner, the button could no longer take it, and the focus would stay where it happened to be
  // (on the page under the question, after a double click) or be lost.
  useEffect(() => {
    if (!answered) return;
    let gone = 0;
    let frame = requestAnimationFrame(function wait() {
      // Two frames after the panel has left the page: the focus returns in the first one.
      if (document.querySelector('[role="dialog"]') || ++gone < 3) frame = requestAnimationFrame(wait);
      else setDecision(confirmed.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [answered]);
  const save = async () => {
    // Does nothing while another save is in flight.
    const saved = await form.save(async (values) => {
      onSave(values);
      await new Promise((resolve) => setTimeout(resolve, saveDelay));
      if (saveOutcome === 'error') throw new Error(SAVE_ERROR);
      return values;
    });
    if (!saved) return;
    // The fields stay editable during the save: what was typed meanwhile is not saved, so the edit goes on with it. Read
    // from the form, not from this render, which is the one of the press on "Save".
    const { values, baseline } = form.getLatest();
    if (values === baseline) leaveEditing();
  };
  return (
    <div style={{ height: '100dvh' }}>
      <ObjectPage>
        <ObjectPageHeader
          title={title}
          subtitle={form.baseline.name}
          status={
            // There before the decision, so the new status is announced.
            <span role="status" style={{ display: 'inline-flex' }}>
              <StatusBadge tone={decision ? OUTCOMES[decision].tone : RECORD_STATUS_TONE[RECORD.status]}>
                {decision ? OUTCOMES[decision].label : RECORD_STATUS_LABEL[RECORD.status]}
              </StatusBadge>
            </span>
          }
          actions={
            <Button
              ref={editRef}
              variant="secondary"
              disabledReason={decision ? OUTCOMES[decision].reason : editing ? EDITING_REASON : undefined}
              onClick={enterEditing}
            >
              Edit
            </Button>
          }
        />
        <ObjectPageSection id="general" title="General">
          <div style={{ display: 'grid', maxWidth: 420 }}>
            {text('name', 'Name', firstFieldRef)}
            {text('ownerName', 'Owner')}
            {text('dueOn', 'Due date')}
          </div>
        </ObjectPageSection>
        <ObjectPageSection id="details" title="Details">
          <div style={{ display: 'grid', maxWidth: 420 }}>
            {text('reference', 'Reference')}
            {text('notes', 'Notes')}
          </div>
        </ObjectPageSection>
        {/* One footer: its actions change with the edit, and it hides once the record is decided, keeping its room.
            The keys give each set its own buttons, so the focus on "Cancel" never becomes a focus on "Reject". */}
        <ObjectPageFooter
          visible={!decision}
          label={editing ? 'Save actions' : 'Decision actions'}
          message={editing ? errorText(form.saveError) : undefined}
          messageTone="error"
        >
          {editing ? (
            <>
              <Button
                key="cancel"
                variant="secondary"
                aria-disabled={form.isSaving || undefined}
                onClick={() => {
                  if (form.isSaving) return;
                  form.reset();
                  leaveEditing();
                }}
              >
                Cancel
              </Button>
              <Button key="save" variant="primary" aria-disabled={form.isSaving || undefined} onClick={() => void save()}>
                Save
              </Button>
            </>
          ) : (
            <>
              <Button key="reject" variant="secondary" onClick={(event) => void decide('reject', event.currentTarget)}>
                Reject
              </Button>
              <Button key="approve" variant="primary" disabledReason={approvalBlocked ? BLOCKED_REASON : undefined} onClick={(event) => void decide('approve', event.currentTarget)}>
                Approve
              </Button>
            </>
          )}
        </ObjectPageFooter>
      </ObjectPage>
      {confirmDialog}
    </div>
  );
}

/**
 * Edit or approve: a record that can be both edited and approved. The footer holds one set of actions at a time:
 * "Reject" and "Approve", then "Cancel" and "Save" while the record is being edited, then the decisions again. The bar
 * keeps its room, so the content does not move. "Edit" stays in the header, in its place, and says why it is
 * unavailable during the edit. The focus goes to the first field on "Edit" and back to "Edit" after "Cancel" or a
 * successful save, unless the user has moved it to a field meanwhile; when the save fails the bar stays, with its
 * message. The fields stay editable during a save: a change made meanwhile is kept, and the edit goes on until it is
 * saved or cancelled too.
 *
 * "Reject" takes the place of "Cancel", and "Approve" the place of "Save". A decision cannot be undone, so each one asks
 * for confirmation: a second press on the same spot opens the question at most, and decides nothing.
 *
 * Once a decision is confirmed, the status in the header becomes "Approved" or "Rejected" (announced to screen
 * readers), "Reject" and "Approve" go away, "Edit" stays in its place and says why it is unavailable, and the focus goes
 * to the title. Reload the story to try again.
 *
 * Controls: `title`, `approvalBlocked` ("Approve" stays focusable and says why), `saveOutcome` and `saveDelay`.
 * Actions: `onApprove`, `onReject`, `onSave`. The play function opens the question of "Reject" and leaves it, edits a
 * field and cancels, then approves (rejects when the approval is blocked), and checks the status, the actions, the focus
 * and that nothing moved.
 */
export const EditOrApprove: StoryObj<EditOrApproveArgs> = {
  tags: ['visual'],
  argTypes: storyControls({
    title: { control: 'text', description: 'The record title.' },
    approvalBlocked: { control: 'boolean', description: 'The user may not approve this record: "Approve" is unavailable, with its reason.' },
    saveOutcome: { control: 'radio', options: ['success', 'error'], description: 'How the save answers: the values are stored, or the save is rejected with an error.' },
    saveDelay: { control: { type: 'range', min: 0, max: 3000, step: 100 }, description: 'How long the save takes, in milliseconds.' },
    onApprove: { control: false, description: 'The footer\'s "Approve" button, once confirmed.' },
    onReject: { control: false, description: 'The footer\'s "Reject" button, once confirmed.' },
    onSave: { control: false, description: 'Called with the values sent, when "Save" is pressed (whatever the outcome).' },
  }),
  args: {
    title: `Record ${RECORD.code}`,
    approvalBlocked: false,
    saveOutcome: 'success',
    saveDelay: 400,
    onApprove: fn(),
    onReject: fn(),
    onSave: fn(),
  },
  render: (args) => <EditOrApproveDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    const bar = canvasElement.querySelector('[data-object-page-footer]') as HTMLElement;
    // By name: a button that is not available holds the text of its reason too.
    const expectSet = async (first: string, last: string) => {
      const buttons = within(bar).getAllByRole('button');
      await expect(buttons).toHaveLength(2);
      await expect(buttons[0]).toHaveAccessibleName(first);
      await expect(buttons[1]).toHaveAccessibleName(last);
    };
    const name = canvas.getByRole('textbox', { name: 'Name' });
    const edit = canvas.getByRole('button', { name: 'Edit' });
    // The place of the first field in the scrolled content, and the room of the footer.
    const placement = () => [Math.round(name.getBoundingClientRect().top + scroller.scrollTop), Math.round(scroller.getBoundingClientRect().bottom), bar.offsetHeight];
    const before = placement();
    await expectSet('Reject', 'Approve');

    const body = within(canvasElement.ownerDocument.body);
    const reject = within(bar).getByRole('button', { name: 'Reject' });
    await userEvent.click(reject);
    await userEvent.click(await body.findByRole('button', { name: 'Cancel' }));
    // The focus comes back after the exit animation of the panel.
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(reject).toHaveFocus());
    await expect(args.onReject).not.toHaveBeenCalled();

    await userEvent.click(edit);
    await expectSet('Cancel', 'Save');
    await expect(name).toHaveFocus();
    await expect(edit).toHaveAttribute('aria-disabled', 'true');
    await expect(placement()).toEqual(before);

    await userEvent.type(name, ' (revised)');
    await userEvent.click(within(bar).getByRole('button', { name: 'Cancel' }));
    await expectSet('Reject', 'Approve');
    await expect(name).toHaveValue(BASELINE.name);
    await waitFor(() => expect(edit).toHaveFocus());
    await expect(placement()).toEqual(before);
    await expect(args.onSave).not.toHaveBeenCalled();

    const [choice, confirmLabel, called] = args.approvalBlocked
      ? (['Reject', 'Reject record', args.onReject] as const)
      : (['Approve', 'Approve record', args.onApprove] as const);
    await userEvent.click(within(bar).getByRole('button', { name: choice }));
    await expect(called).not.toHaveBeenCalled();
    await userEvent.click(await body.findByRole('button', { name: confirmLabel }));
    await waitFor(() => expect(canvas.getByRole('heading', { level: 1 })).toHaveFocus());
    await expect(called).toHaveBeenCalledTimes(1);
    await expect(body.queryByRole('dialog')).toBeNull();
    await expect(canvas.getByText(args.approvalBlocked ? 'Rejected' : 'Approved')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Reject' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /^Approve/ })).toBeNull();
    await expect(edit).toHaveAttribute('aria-disabled', 'true');
    await expect(placement()).toEqual(before);
  },
};

// The same story without its play, with the decisions still open: for the e2e, to try on a phone, and the baseline of
// the bar (the play of `EditOrApprove` ends decided).
export const EditOrApproveNoPlay: StoryObj<EditOrApproveArgs> = { ...EditOrApprove, name: 'Edit Or Approve (no play)', tags: ['visual', 'internal'], play: undefined };
