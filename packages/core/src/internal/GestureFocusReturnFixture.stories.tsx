// Internal fixture for the return of the focus in the task of the key or of the click that closes an overlay (#1215).
// `Actions` reports every focus, blur and click it receives, and the page says what else a key reached: a form that is
// sent, an overlay that opens again. Driven by `e2e/gesture-focus-return.spec.ts`.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DatePicker } from '../date-picker/DatePicker';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';

function GesturePage() {
  const [events, setEvents] = useState<string[]>([]);
  const add = (event: string) => setEvents((all) => [...all, event]);
  const [dialog, setDialog] = useState(false);
  const [edit, setEdit] = useState(false);
  const [moved, setMoved] = useState(0);
  const note = useRef<HTMLInputElement>(null);
  // An application that moves the focus from an effect on the choice.
  useEffect(() => {
    if (moved) note.current?.focus();
  }, [moved]);
  const elsewhere: RefObject<HTMLButtonElement | null> = useRef(null);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start', minHeight: 500 }}>
      <button type="button">Before</button>
      <Menu>
        <MenuTrigger onFocus={() => add('focus')} onBlur={() => add('blur')} onClick={() => add('click')}>
          Actions
        </MenuTrigger>
        <MenuContent>
          <MenuItem>Copy</MenuItem>
          <MenuItem onSelect={() => setDialog(true)}>Delete</MenuItem>
          <MenuItem onSelect={() => setTimeout(() => setDialog(true))}>Delete later</MenuItem>
          <MenuItem onSelect={() => setMoved((n) => n + 1)}>Go to the note</MenuItem>
        </MenuContent>
      </Menu>
      <button type="button">After</button>
      <Menu>
        <MenuTrigger>More</MenuTrigger>
        <MenuContent onCloseAutoFocus={() => elsewhere.current?.focus()}>
          <MenuItem>Print</MenuItem>
        </MenuContent>
      </Menu>
      <button type="button" ref={elsewhere}>
        Elsewhere
      </button>
      <input aria-label="Note" ref={note} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          add('submit');
        }}
      >
        <DatePicker aria-label="Due date" defaultValue="2026-12-10" />
        <button type="submit">Send</button>
      </form>
      {/* Closed by its own Enter, whose default is not prevented: that default must not press the button again. */}
      <Dialog open={edit} onOpenChange={setEdit}>
        <DialogTrigger>Edit</DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Edit the name</DialogTitle>
          <input aria-label="Name" onKeyDown={(event) => event.key === 'Enter' && setEdit(false)} />
        </DialogContent>
      </Dialog>
      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Delete the order?</DialogTitle>
          <button type="button" onClick={() => setDialog(false)}>
            Keep
          </button>
        </DialogContent>
      </Dialog>
      <output aria-label="Events">{events.join(' ')}</output>
    </div>
  );
}

const meta: Meta = {
  title: 'Internal/GestureFocusReturnFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  render: () => <GesturePage />,
};

export default meta;

/** No play function: the e2e tests drive it with the real keyboard, mouse and touch. */
export const Manual: StoryObj = {};
