import type { Meta, StoryObj } from '@storybook/react-vite';
import { addons } from 'storybook/preview-api';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Input } from '../input/Input';
import { exampleStory } from '../internal/example-story';
import { internalIcons } from '../internal/icons';
import { CLASS_NAME_ARG, storyControl, withoutControls } from '../internal/story-docs';
import { PageLayout } from '../page-layout/PageLayout';
import { Title } from '../typography/Title';
import { PageInfo, type PageInfoItem, type PageInfoProps } from './PageInfo';

interface DemoArgs extends Omit<PageInfoProps, 'items'> {
  itemCount: number;
  withIcons: boolean;
  containerWidth: number;
  values: DemoValues;
}

/** Demo states of the values: as loaded, still loading (every value absent), or grown (larger numbers). */
type DemoValues = 'loaded' | 'loading' | 'grown';

// Neutral figures of a list page; the numbers are formatted in `locale`.
const FIGURES: Omit<PageInfoItem, 'icon'>[] = [
  { id: 'open', label: 'Open', value: 12 },
  { id: 'overdue', label: 'Overdue', value: 3 },
  { id: 'total', label: 'Total amount', value: 4200.5 },
  { id: 'updated', label: 'Last update', value: 'Today, 09:30' },
  { id: 'closed', label: 'Closed this month', value: 1234 },
  { id: 'average', label: 'Average age (days)', value: 6.4 },
  { id: 'owner', label: 'Owner', value: null },
  { id: 'approved', label: 'Approved', value: 98 },
];
// The same figures, grown (a live count that went from 12 to 1,234): the row must not move.
const GROWN: Record<string, number> = { open: 1234, overdue: 345, total: 14200.5, closed: 12345, average: 16.4, approved: 1098 };
const ICONS = [internalIcons.info, internalIcons.warning, internalIcons.success, internalIcons.check];

function demoItems(count: number, withIcons: boolean, values: DemoValues = 'loaded'): PageInfoItem[] {
  return FIGURES.slice(0, count).map((figure, i) => {
    const value = values === 'loading' ? null : values === 'grown' ? (GROWN[figure.id] ?? figure.value) : figure.value;
    const item = { ...figure, value };
    return withIcons ? { ...item, icon: ICONS[i % ICONS.length] } : item;
  });
}

const meta: Meta<DemoArgs> = {
  title: 'Data/PageInfo',
  component: PageInfo as never,
  argTypes: {
    // `items` is built by the demo from `itemCount`, `withIcons` and `values`.
    ...withoutControls('items', 'labels'),
    className: CLASS_NAME_ARG,
    variant: { control: 'radio', options: ['flat', 'cards'] },
    label: { control: 'text' },
    locale: { control: 'select', options: ['en-US', 'de-DE', 'fr-FR', 'it-IT'] },
    itemCount: storyControl({ control: { type: 'range', min: 0, max: 8, step: 1 }, description: 'How many items the demo passes in `items`.' }),
    withIcons: storyControl({ control: 'boolean', description: 'Gives every item an `icon`.' }),
    containerWidth: storyControl({
      control: { type: 'range', min: 280, max: 1280, step: 1 },
      description: 'Width of the parent, in px (never wider than the window): the cards scroll sideways below 640px.',
    }),
    values: storyControl({
      control: 'radio',
      options: ['loaded', 'loading', 'grown'],
      description: 'Demo: the values as loaded, still loading (absent, shown as a dash) or grown; the row keeps its height.',
    }),
  },
  args: { variant: 'flat', label: 'Summary', locale: 'en-US', itemCount: 4, withIcons: false, containerWidth: 1280, values: 'loaded' },
  render: ({ itemCount, withIcons, containerWidth, values, ...rest }) => (
    <div data-testid="frame" style={{ width: containerWidth, maxWidth: '100%' }}>
      <PageInfo {...rest} data-testid="page-info" items={demoItems(itemCount, withIcons, values)} />
    </div>
  ),
};

export default meta;
type Story = StoryObj<DemoArgs>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('PageInfo.example.tsx', {}, { layout: 'padded' }) };

// Changes the args of the running story, as the Controls panel does (the story is not re-mounted).
function setArgs(storyId: string, updatedArgs: Partial<DemoArgs>): void {
  addons.getChannel().emit('updateStoryArgs', { storyId, updatedArgs });
}

const visibility = (side: 'start' | 'end', root: HTMLElement) =>
  getComputedStyle(root.querySelector(`[data-rop-page-info-edge="${side}"]`)!).visibility;

/**
 * The controls drive every prop. The play switches to `cards` in a 375px parent, checks the shade on the inline end,
 * scrolls the region to the end with the arrow keys and checks the shade moved to the start, then sets the items to
 * none and checks that nothing is rendered.
 */
export const Playground: Story = {
  tags: ['playground', '!visual'],
  play: async ({ canvasElement, id }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('list', { name: 'Summary' })).toBeInTheDocument();
    await expect(canvas.queryByRole('region')).toBeNull();

    setArgs(id, { variant: 'cards', containerWidth: 375 });
    const region = await canvas.findByRole('region', { name: 'Summary' });
    const root = canvas.getByTestId('page-info');
    await waitFor(() => expect(visibility('end', root)).toBe('visible'));
    await expect(visibility('start', root)).toBe('hidden');

    region.focus();
    for (let i = 0; i < 40 && region.scrollLeft < region.scrollWidth - region.clientWidth - 1; i++) {
      await userEvent.keyboard('{ArrowRight}');
    }
    await waitFor(() => expect(region).not.toHaveAttribute('data-rop-overflow-end'));
    await waitFor(() => expect(visibility('start', root)).toBe('visible'));
    await waitFor(() => expect(visibility('end', root)).toBe('hidden'));

    setArgs(id, { itemCount: 0 });
    await waitFor(() => expect(canvas.queryByRole('list')).toBeNull());
    await expect(canvas.getByTestId('frame')).toBeEmptyDOMElement();
  },
};

/** The flat row: label and value as running text, a dot between items. */
export const Flat: Story = { tags: ['visual'], args: { withIcons: true } };

/** Stat cards: below 640px of width they stay on one line and scroll sideways, with a shade on the clipped side. */
export const Cards: Story = { tags: ['visual', 'visual-forced-colors'], args: { variant: 'cards', withIcons: true } };

/** In a page layout: the info row under the title, above the filters and the body. */
export const InPageLayout: Story = {
  tags: ['!visual'],
  parameters: { controls: { disable: true } },
  render: ({ variant, locale }) => (
    <PageLayout
      title={<Title level={1}>Invoices</Title>}
      info={<PageInfo variant={variant} locale={locale} items={demoItems(4, false)} />}
      filters={<Input aria-label="Search invoices" placeholder="Search invoices" />}
    >
      <p style={{ margin: 0 }}>The body of the page.</p>
    </PageLayout>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = canvas.getByRole('heading', { level: 1 });
    const info = canvas.getByRole('list', { name: 'Summary' });
    const filters = canvas.getByRole('textbox', { name: 'Search invoices' });
    // Row order: title, info, filters.
    await expect(info.getBoundingClientRect().top).toBeGreaterThan(title.getBoundingClientRect().bottom);
    await expect(filters.getBoundingClientRect().top).toBeGreaterThan(info.getBoundingClientRect().bottom);
  },
};
