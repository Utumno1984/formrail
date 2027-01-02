import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { exampleStory } from '../internal/example-story';
import { CLASS_NAME_ARG, storyControl, withoutControls } from '../internal/story-docs';
import { ActionBar, type ActionBarAction, type ActionBarProps } from './ActionBar';

type Id = 'save' | 'duplicate' | 'export' | 'archive' | 'delete';

interface DemoArgs extends Omit<ActionBarProps, 'actions' | 'onSelect'> {
  containerWidth: number;
  withPrimary: boolean;
  withDanger: boolean;
  disabledOn: Id | 'none';
  onAction: (id: string) => void;
}

const DOCS = `A line of actions, given as data. The ones that do not fit the container go into a "More actions" menu, the least important first, and come back when there is room.

### Hide or disable?

- **Hide** an action that does not belong to the current state: "Publish" on a page that is already public. A button that can never be pressed is noise.
- **Disable it, with a \`disabledReason\`**, when people can expect it and wonder why it is missing: "Publish" on a draft, with "Save your changes first". Better in the menu (\`overflow: 'always'\`) than on the line.
- **Say that an asynchronous action is running**, with its \`actionStatus\` and an \`icon\`: never with \`disabled\`, which loses the focus.
- **Actions on a selection** appear only with a selection. The label says how many rows they act on: "Approve (3)".`;

const meta: Meta<DemoArgs> = {
  title: 'Primitives/ActionBar',
  // The stories build the actions from their own controls (`Meta<DemoArgs>`): `never` keeps the props of the component.
  component: ActionBar as never,
  parameters: { layout: 'padded', docs: { description: { component: DOCS } } },
  argTypes: {
    'aria-label': { control: 'text' },
    maxVisible: { control: { type: 'number', min: 0, max: 5, step: 1 } },
    className: CLASS_NAME_ARG,
    ...withoutControls('actions', 'labels', 'moreIcon'),
    containerWidth: storyControl({ control: { type: 'range', min: 160, max: 900, step: 10 }, description: 'Width of the demo container (px).' }),
    withPrimary: storyControl({ control: 'boolean', description: 'The first action is `primary`.' }),
    withDanger: storyControl({ control: 'boolean', description: 'Adds a destructive action (`tone: \'danger\'`).' }),
    disabledOn: storyControl({
      control: 'select',
      options: ['none', 'save', 'duplicate', 'export', 'archive', 'delete'],
      description: 'The action with a `disabledReason`.',
    }),
    onAction: storyControl({ control: false, description: "Called by the `onSelect` of every action of the demo, with the action's id." }),
  },
  args: { 'aria-label': 'Record actions', containerWidth: 640, withPrimary: true, withDanger: true, disabledOn: 'none', onAction: fn() },
  render: ({ containerWidth, withPrimary, withDanger, disabledOn, onAction, ...args }) => {
    const action = (id: Id, label: string, rest: Partial<ActionBarAction> = {}): ActionBarAction => ({
      id,
      label,
      onSelect: () => onAction(id),
      disabledReason: disabledOn === id ? 'Only the owner of the record can do this' : undefined,
      ...rest,
    });
    return (
      <div data-testid="container" style={{ width: containerWidth, maxWidth: '100%' }}>
        <ActionBar
          {...args}
          actions={[
            action('save', 'Save', { emphasis: withPrimary ? 'primary' : 'secondary' }),
            action('duplicate', 'Duplicate'),
            action('export', 'Export'),
            action('archive', 'Archive', { emphasis: 'tertiary' }),
            ...(withDanger ? [action('delete', 'Delete…', { tone: 'danger' })] : []),
          ]}
        />
      </div>
    );
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('ActionBar.example.tsx') };

/**
 * Controls: the width of the container, how many actions at most are on the line, a primary and a destructive action,
 * an action that is unavailable. The play function narrows the container, opens "More actions", runs an action from
 * there, and checks that the focus is back on the button.
 */
export const Playground: Story = {
  tags: ['playground'],
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const container = canvas.getByTestId('container');
    const bar = canvas.getByRole('toolbar', { name: 'Record actions' });
    const { height } = bar.getBoundingClientRect();

    container.style.width = '260px';
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Export' })).toBeNull());
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeVisible();
    await expect(bar.getBoundingClientRect().height).toBe(height);

    const more = canvas.getByRole('button', { name: 'More actions' });
    await userEvent.click(more);
    const menu = within(await within(canvasElement.ownerDocument.body).findByRole('menu', { name: 'More actions' }));
    await userEvent.click(menu.getByRole('menuitem', { name: 'Export' }));
    await expect(args.onAction).toHaveBeenCalledTimes(1);
    await expect(args.onAction).toHaveBeenCalledWith('export');
    await waitFor(() => expect(more).toHaveFocus());

    container.style.width = `${args.containerWidth}px`;
  },
};

/** Visual: at rest. On a narrow screen part of the actions is in the menu. */
export const Rest: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  args: { containerWidth: 900 },
};

/** Visual: the menu open, with an action that is unavailable and a destructive one. */
export const MenuOpen: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  args: { containerWidth: 280, disabledOn: 'archive' },
  decorators: [
    (Story) => (
      <div style={{ minHeight: 320 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'More actions' }));
    await within(canvasElement.ownerDocument.body).findByRole('menu');
  },
};

const FILE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M6 3h8l4 4v14H6zM14 3v4h4" />
  </svg>
);

/** Visual: the `actionStatus` of an action, on the line and in the open menu. The last item has no icon: its bin stays. */
export const Statuses: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ minHeight: 320 }}>
      <ActionBar
        aria-label="Record actions"
        maxVisible={1}
        actions={[
          { id: 'save', label: 'Save', emphasis: 'primary', icon: FILE_ICON, actionStatus: 'pending', onSelect: () => {} },
          ...(['idle', 'pending', 'success', 'error', 'partial'] as const).map((actionStatus) => ({
            id: actionStatus,
            label: `Export (${actionStatus})`,
            icon: FILE_ICON,
            actionStatus,
            onSelect: () => {},
          })),
          { id: 'delete', label: 'Delete… (pending)', tone: 'danger', actionStatus: 'pending', onSelect: () => {} },
        ]}
      />
    </div>
  ),
  play: MenuOpen.play,
};
