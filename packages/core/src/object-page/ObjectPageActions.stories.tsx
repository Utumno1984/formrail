import { useEffect, useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { ActionBarAction } from '../action-bar/ActionBar';
import type { AsyncActionStatus } from '../async-action/async-action-status';
import { RECORD_STATUS_LABEL, RECORD_STATUS_TONE, getRecordDetail } from '../internal/demo-data';
import { exampleStory } from '../internal/example-story';
import { settleMotion } from '../internal/settle-motion';
import { storyControl, withoutControls } from '../internal/story-docs';
import { StatusBadge } from '../status-badge/StatusBadge';
import { ObjectPage } from './ObjectPage';
import { ObjectPageActions, type ObjectPageActionsProps } from './ObjectPageActions';
import { ObjectPageHeader } from './ObjectPageHeader';
import { ObjectPageSection } from './ObjectPageSection';

const RECORD = getRecordDetail('rec-42');
const LONG_TITLE = `Record ${RECORD.code}: a deliberately long name that wraps over several lines because a title is never truncated, kept by its owner for the whole group`;

type Id = 'edit' | 'duplicate' | 'export' | 'print' | 'delete';

interface DemoArgs extends Omit<ObjectPageActionsProps, 'items'> {
  title: string;
  actionCount: number;
  withPrimary: boolean;
  disabledOn: Id | 'none';
  onAction: (id: string) => void;
}

// Inline styles: the stories are not scanned by Tailwind, so a class only used here would not exist.
const FRAME: CSSProperties = { height: '100dvh', boxSizing: 'border-box', background: 'var(--color-rop-surface, #fff)' };

const DOCS = `The actions of an \`ObjectPageHeader\`, given as data to its \`actions\`. They have a fixed share of the header: the ones that do not fit go into a "⋯" menu, the least important first, and come back when there is room.

- The \`primary\` action is always in view, last. With none, the one with the highest \`priority\` that is not destructive.
- Destructive actions (\`tone: 'danger'\`) are in the menu at every width, last and apart. Two or more actions, all destructive: only "⋯".
- A single action has no menu.
- On a phone the menu is a panel at the bottom of the screen.
- One Tab stop for all the actions, then the arrow keys.
- \`actionStatus\` says where an asynchronous action stands, in the header and in the menu. "⋯" does not say that an action behind it is running, and nothing is announced: say the outcome yourself.

Actions with a look or a state of their own can still be given as elements to \`actions\`: nothing goes into a menu then. The actions that close the work on the record go in \`ObjectPageFooter\`.`;

const meta: Meta<DemoArgs> = {
  title: 'Floorplans/Object Page/Header Actions',
  // The stories build the actions from their own controls (`Meta<DemoArgs>`): `never` keeps the props of the component.
  component: ObjectPageActions as never,
  parameters: { layout: 'fullscreen', docs: { description: { component: DOCS } } },
  argTypes: {
    'aria-label': { control: 'text' },
    ...withoutControls('items', 'labels'),
    title: storyControl({ control: 'text', description: 'The `title` of the `ObjectPageHeader`: it never changes which actions are in view.' }),
    actionCount: storyControl({ control: { type: 'range', min: 1, max: 5, step: 1 }, description: 'How many actions the demo has.' }),
    withPrimary: storyControl({ control: 'boolean', description: 'The first action is `primary`.' }),
    disabledOn: storyControl({
      control: 'select',
      options: ['none', 'edit', 'duplicate', 'export', 'print', 'delete'],
      description: 'The action with a `disabledReason`.',
    }),
    onAction: storyControl({ control: false, description: "Called by the `onSelect` of every action of the demo, with the action's id." }),
  },
  args: { 'aria-label': 'Page actions', title: `Record ${RECORD.code}`, actionCount: 5, withPrimary: true, disabledOn: 'none', onAction: fn() },
  render: ({ title, actionCount, withPrimary, disabledOn, onAction, ...args }) => {
    const action = (id: Id, label: string, rest: Partial<ActionBarAction> = {}): ActionBarAction => ({
      id,
      label,
      onSelect: () => onAction(id),
      disabledReason: disabledOn === id ? 'Only the owner of the record can do this' : undefined,
      ...rest,
    });
    const items = [
      action('edit', 'Edit', { emphasis: withPrimary ? 'primary' : 'secondary' }),
      action('duplicate', 'Duplicate'),
      action('export', 'Export'),
      action('print', 'Print the summary sheet'),
      action('delete', 'Delete…', { tone: 'danger' }),
    ];
    return (
      <div style={FRAME}>
        <ObjectPage>
          <ObjectPageHeader
            title={title}
            subtitle={RECORD.name}
            status={<StatusBadge tone={RECORD_STATUS_TONE[RECORD.status]}>{RECORD_STATUS_LABEL[RECORD.status]}</StatusBadge>}
            actions={<ObjectPageActions {...args} items={items.slice(0, actionCount)} />}
          />
          {['General', 'Details', 'Notes'].map((name) => (
            <ObjectPageSection key={name} id={name.toLowerCase()} title={name}>
              <div style={{ height: 360, padding: 12, borderRadius: 8, boxSizing: 'border-box', background: 'var(--color-rop-blue-50, #eef5fc)' }}>Content of {name}</div>
            </ObjectPageSection>
          ))}
        </ObjectPage>
      </div>
    );
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('ObjectPageActions.example.tsx') };

/**
 * Controls: the title, how many actions, a primary one, one that is unavailable. The play function opens "⋯", runs an
 * action from there and checks that the focus is back on the button.
 */
export const Playground: Story = {
  tags: ['playground'],
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = within(canvas.getByRole('toolbar', { name: args['aria-label'] }));
    await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible();
    const more = bar.getByRole('button', { name: /^More actions, \d$/ });
    await userEvent.click(more);
    const menu = within(await within(canvasElement.ownerDocument.body).findByRole('menu', { name: /^More actions/ }));
    await userEvent.click(menu.getByRole('menuitem', { name: 'Delete…' }));
    await expect(args.onAction).toHaveBeenCalledTimes(1);
    await expect(args.onAction).toHaveBeenCalledWith('delete');
    await waitFor(() => expect(more).toHaveFocus());
  },
};

const SEND_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 12 20 4l-5 16-3.5-6.5zM11.5 13.5 20 4" />
  </svg>
);

function AsyncActionsDemo({ onAction }: Pick<DemoArgs, 'onAction'>) {
  const [status, setStatus] = useState<AsyncActionStatus>('idle');
  useEffect(() => {
    if (status !== 'pending') return undefined;
    const timer = setTimeout(() => setStatus('success'), 1000);
    return () => clearTimeout(timer);
  }, [status]);
  const send = () => {
    // At once: from the next render the action does nothing until it ends.
    setStatus('pending');
    onAction('send');
  };
  const items: ActionBarAction[] = [
    { id: 'edit', label: 'Edit', emphasis: 'primary', onSelect: () => onAction('edit') },
    { id: 'send', label: 'Send by email', icon: SEND_ICON, overflow: 'always', actionStatus: status, onSelect: send },
  ];
  return (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader title={`Record ${RECORD.code}`} subtitle={RECORD.name} actions={<ObjectPageActions items={items} />} />
        <ObjectPageSection id="general" title="General">
          <p role="status">{{ idle: 'Not sent yet', pending: 'Sending…', success: 'Sent' }[status as string]}</p>
        </ObjectPageSection>
      </ObjectPage>
    </div>
  );
}

/**
 * An asynchronous action behind "⋯", with its `actionStatus`. The play function runs it, opens the menu again while it is
 * running, presses it once more (nothing happens) and sees the item change when it ends.
 */
export const AsyncAction: Story = {
  tags: ['!visual'],
  parameters: { controls: { disable: true } },
  render: ({ onAction }) => <AsyncActionsDemo onAction={onAction} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const more = canvas.getByRole('button', { name: 'More actions, 1' });
    await userEvent.click(more);
    await userEvent.click(await page.findByRole('menuitem', { name: 'Send by email' }));
    await waitFor(() => expect(more).toHaveFocus());
    await userEvent.click(more);
    const item = await page.findByRole('menuitem', { name: 'Send by email' });
    await expect(item).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(item);
    await expect(args.onAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(item).not.toHaveAttribute('aria-busy'), { timeout: 3000 });
    await expect(item).toBeVisible();
    await expect(canvas.getByText('Sent')).toBeInTheDocument();
  },
};

/** Many actions and a long title: the main action and "⋯" stay in view, the title keeps its room. */
export const ManyActions: Story = {
  tags: ['edge-case', 'visual'],
  parameters: { controls: { disable: true } },
  args: { title: LONG_TITLE },
};

/** Visual: the menu open, with an action that is unavailable and a destructive one. On a phone it is a panel. */
export const MenuOpen: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  args: { title: LONG_TITLE, disabledOn: 'duplicate' },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: /^More actions, / }));
    await within(canvasElement.ownerDocument.body).findByRole('menu');
    await settleMotion();
  },
};

/** Visual: the page scrolled. On a phone the header is one row: the title is cut, the same actions are in view. */
export const Scrolled: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  args: { title: LONG_TITLE },
  play: async ({ canvasElement }) => {
    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    scroller.scrollTop = scroller.scrollHeight;
    await waitFor(() => expect(scroller.firstElementChild).toHaveAttribute('data-object-page-pinned'));
    if (window.matchMedia('(width < 40rem)').matches) {
      await waitFor(() => expect(scroller.firstElementChild).toHaveAttribute('data-object-page-condensed', ''));
    }
  },
};
