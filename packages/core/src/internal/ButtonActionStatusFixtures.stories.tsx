// Internal fixture of `actionStatus` on Button (e2e/button-action-status.spec.ts). The test sets the status with a
// `rop-status` event on the window, so nothing on the page takes the focus or the pointer for it. Not documented, not
// photographed, no `play` function.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import type { AsyncActionStatus } from '../async-action/async-action-status';
import { Button, type ButtonIconSize, type ButtonTextSize, type ButtonVariant } from '../button/Button';
import { Dialog, DialogBody, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageFooter } from '../object-page/ObjectPageFooter';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { trashIcon } from './icons';

const meta = {
  title: 'Internal/ButtonActionStatusFixtures',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { controls: { disable: true } },
} satisfies Meta;
export default meta;

function useStatus() {
  const [status, setStatus] = useState<AsyncActionStatus>('idle');
  useEffect(() => {
    const set = (event: Event) => setStatus((event as CustomEvent<AsyncActionStatus>).detail);
    window.addEventListener('rop-status', set);
    return () => window.removeEventListener('rop-status', set);
  }, []);
  return [status, setStatus] as const;
}

/** An icon-only button among the actions of the header and of the footer. */
function PageDemo() {
  const [status] = useStatus();
  const remove = (where: string) => (
    <Button size="icon-md" aria-label={`Delete, ${where}`} actionStatus={status}>
      {trashIcon}
    </Button>
  );
  const actions = (where: string) => (
    <>
      <Button>Reject</Button>
      {remove(where)}
      <Button variant="primary">Approve</Button>
    </>
  );
  return (
    <div style={{ height: '100dvh' }}>
      <ObjectPage>
        <ObjectPageHeader title="Record 42" actions={actions('header')} />
        <ObjectPageFooter visible>{actions('footer')}</ObjectPageFooter>
        <ObjectPageSection id="general" title="General">
          General
        </ObjectPageSection>
      </ObjectPage>
    </div>
  );
}
export const Page: StoryObj = { parameters: { layout: 'fullscreen' }, render: () => <PageDemo /> };

/** Buttons in a clickable card, whose own `onClick` stops the click; each run sets `pending` at once. */
function ActivationDemo() {
  const [status, setStatus] = useStatus();
  const [runs, setRuns] = useState(0);
  const [card, setCard] = useState(0);
  const run = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    setRuns((n) => n + 1);
    setStatus('pending');
  };
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the clickable card of the case under test
    <div style={{ padding: 40, display: 'flex', gap: 16 }} onClick={() => setCard((n) => n + 1)}>
      <Button leadingIcon={trashIcon} actionStatus={status} onClick={run}>
        Archive
      </Button>
      <Button size="icon-md" aria-label="Delete" actionStatus={status} onClick={run}>
        {trashIcon}
      </Button>
      <output data-testid="counts">{`runs ${runs}, card ${card}`}</output>
    </div>
  );
}
export const Activation: StoryObj = { render: () => <ActivationDemo /> };

/** A button in a card that records the keys pressed in it and not yet released, and every key event it gets. */
function KeysDemo() {
  const [status, setStatus] = useStatus();
  const [held, setHeld] = useState<string[]>([]);
  const [events, setEvents] = useState<string[]>([]);
  const record = (event: React.KeyboardEvent) => {
    const key = event.key === ' ' ? 'Space' : event.key;
    const down = event.type === 'keydown';
    setHeld((all) => (down ? [...new Set([...all, key])] : all.filter((other) => other !== key)));
    setEvents((all) => [...all, `${down ? 'down' : 'up'}:${key}`]);
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- the container of the case under test
    <div style={{ padding: 40, display: 'grid', gap: 16, justifyItems: 'start' }} onKeyDown={record} onKeyUp={record}>
      <Button leadingIcon={trashIcon} actionStatus={status} onClick={() => setStatus('pending')}>
        Archive
      </Button>
      <output data-testid="held">{`held: ${held.join(' ')}`}</output>
      <output data-testid="events">{events.join(' ')}</output>
    </div>
  );
}
export const Keys: StoryObj = { render: () => <KeysDemo /> };

/** The ways to send a form, with its submit button inside it, linked by `form`, or after another submit button. */
function FormsDemo() {
  const [status, setStatus] = useStatus();
  const [sent, setSent] = useState<string[]>([]);
  const form = (id: string) => ({
    id,
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const by = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      setSent((all) => [...all, `${id}:${by?.value ?? ''}`]);
    },
  });
  const save = { type: 'submit', name: 'by', value: 'save', leadingIcon: trashIcon, actionStatus: status } as const;
  return (
    <div style={{ display: 'grid', gap: 16, justifyItems: 'start' }}>
      <form {...form('inside')}>
        <input aria-label="Name inside" defaultValue="" />
        <Button {...save} onClick={() => setStatus('pending')}>
          Save inside
        </Button>
        <Button type="reset" leadingIcon={trashIcon} actionStatus={status}>
          Reset
        </Button>
      </form>
      <form {...form('linked')}>
        <input aria-label="Name linked" />
      </form>
      <Button {...save} form="linked">
        Save linked
      </Button>
      <form {...form('second')}>
        <input aria-label="Name second" />
        <Button type="submit" value="draft">
          Save draft
        </Button>
        <Button {...save}>Save second</Button>
      </form>
      <output data-testid="sent">{sent.join(' ')}</output>
    </div>
  );
}
export const Forms: StoryObj = { render: () => <FormsDemo /> };

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger'];
const SIZES: Exclude<ButtonTextSize, 'inline'>[] = ['sm', 'md', 'lg'];
const ICON_SIZES: ButtonIconSize[] = ['icon-xs', 'icon-sm', 'icon-md'];
const line = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;

/** Every variant and size, and the layouts where a change of the slot would move something. `data-neighbour`: what must not move. */
function GeometryDemo() {
  const [status] = useStatus();
  const of = { actionStatus: status, leadingIcon: trashIcon };
  return (
    <div style={{ display: 'grid', gap: 12, padding: 8, color: 'var(--color-rop-text)' }}>
      {VARIANTS.map((variant) => (
        <div key={variant} style={line}>
          {SIZES.map((size) => (
            <Button key={size} {...of} variant={variant} size={size} data-testid={`${variant}-${size}`}>
              Save
            </Button>
          ))}
          {ICON_SIZES.map((size) => (
            <Button key={size} actionStatus={status} variant={variant} size={size} aria-label={`Delete ${variant} ${size}`}>
              {trashIcon}
            </Button>
          ))}
          <Button {...of} variant={variant} size="inline">
            Retry
          </Button>
          <span data-neighbour="">after</span>
        </div>
      ))}
      <p>
        Send the file{' '}
        <Button {...of} size="inline" variant="ghost">
          again
        </Button>{' '}
        <span data-neighbour="">when ready</span>, or{' '}
        <Button actionStatus={status} size="inline" variant="ghost">
          later
        </Button>{' '}
        <span data-neighbour="">today</span>.
      </p>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span data-neighbour="">Total</span>
        <Button {...of}>Save</Button>
        <Button actionStatus={status}>Send</Button>
        <span data-neighbour="">42</span>
      </div>
      <div style={line}>
        <Button actionStatus={status} leadingIcon={<svg viewBox="0 0 24 24" className="size-6" />}>
          Own size
        </Button>
        <Button actionStatus={status} leadingIcon={(<span />) as never}>
          Not an svg
        </Button>
        <Button {...of} className="p-0">
          No padding
        </Button>
        <Button {...of} className="gap-0">
          No gap
        </Button>
        <span data-neighbour="">after</span>
      </div>
      <div style={{ width: 240 }}>
        <Button {...of} className="w-full">
          Full width
        </Button>
      </div>
      <div style={{ ...line, alignItems: 'flex-start' }}>
        <div style={{ width: 120 }}>
          <Button {...of} data-testid="two-lines">
            Approve all selected records
          </Button>
        </div>
        <span data-neighbour="">after</span>
      </div>
      <div dir="rtl" style={line}>
        <Button {...of} data-testid="rtl">
          Save
        </Button>
        <span data-neighbour="">record</span>
      </div>
    </div>
  );
}
export const Geometry: StoryObj = { parameters: { layout: 'fullscreen' }, render: () => <GeometryDemo /> };

/** A dialog whose opener and inner button both take the status. */
function DialogDemo() {
  const [status] = useStatus();
  return (
    <div style={{ padding: 40 }}>
      <Dialog>
        <DialogTrigger asChild>
          <Button leadingIcon={trashIcon} actionStatus={status}>
            Edit
          </Button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Record 42</DialogTitle>
          <DialogBody>
            <Button leadingIcon={trashIcon} actionStatus={status}>
              Save
            </Button>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
export const InDialog: StoryObj = { render: () => <DialogDemo /> };
