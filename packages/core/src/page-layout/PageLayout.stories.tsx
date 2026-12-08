import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { exampleStory } from '../internal/example-story';
import { CLASS_NAME_ARG, withoutControls } from '../internal/story-docs';
import { Title } from '../typography/Title';
import { PageLayout } from './PageLayout';

const meta = {
  title: 'Floorplans/Page Layout',
  component: PageLayout,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    // The slots take any node: the demo fills them.
    ...withoutControls('breadcrumbs', 'title', 'actions', 'info', 'filters', 'footer', 'children', 'ref'),
    className: CLASS_NAME_ARG,
  },
} satisfies Meta<typeof PageLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('PageLayout.example.tsx', {}, { layout: 'padded' }),
};

/** Only the title and the body: two rows, and no gap left for the slots that are not given. */
export const TitleAndBodyOnly: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    // The layout has no margin of its own: the demo gives it one, like the main area of an app shell.
    <div style={{ boxSizing: 'border-box', padding: 16 }}>
      <PageLayout {...args} data-testid="layout" title={<Title level={1}>Reports</Title>}>
        <p style={{ margin: 0 }}>The body of the page.</p>
      </PageLayout>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const layout = within(canvasElement).getByTestId('layout');
    await expect(layout.children).toHaveLength(2);
  },
};
