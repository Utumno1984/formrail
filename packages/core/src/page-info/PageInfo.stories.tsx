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
  labelContent: DemoLabelContent;
}

/**
 * Demo states of the values: as loaded, still loading (every value absent), grown (larger numbers), or long (a long
 * number, a long amount in the currency format of `locale`, long labels, account numbers and a long status text).
 */
type DemoValues = 'loaded' | 'loading' | 'grown' | 'long';

/**
 * Demo content of the labels: their plain text; text with a `strong` in it; or a block element around one of the two
 * (a `div`, a `p`, a `div` inside a `span`), which the flat row lays out as inline text.
 */
type DemoLabelContent = 'text' | 'strong' | 'div' | 'div-strong' | 'p' | 'span-div';

function DemoLabel({ text, content }: { text: string; content: Exclude<DemoLabelContent, 'text'> }) {
  const [first, ...rest] = text.split(' ');
  // The first word as plain text, the others in a `strong`; a single word is all in it.
  const mixed = rest.length > 0 ? <>{first} <strong>{rest.join(' ')}</strong></> : <strong>{first}</strong>;
  if (content === 'div') return <div>{text}</div>;
  if (content === 'div-strong') return <div>{mixed}</div>;
  if (content === 'p') return <p>{text}</p>;
  if (content === 'span-div') return <span><div>{text}</div></span>;
  return mixed;
}

// Neutral figures of a list page; the numbers are formatted in `locale`, the amount is a string formatted by the app.
const FIGURES: (Omit<PageInfoItem, 'icon' | 'label'> & { label: string })[] = [
  { id: 'open', label: 'Open', value: 12 },
  { id: 'overdue', label: 'Overdue', value: 3 },
  { id: 'total', label: 'Total', value: '€ 4,200' },
  { id: 'updated', label: 'Last update', value: 'Today, 09:30' },
  { id: 'closed', label: 'Closed this month', value: 1234 },
  { id: 'average', label: 'Average age (days)', value: 6.4 },
  { id: 'owner', label: 'Owner', value: null },
  { id: 'approved', label: 'Approved', value: 98 },
];
// The same figures, grown (a live count that went from 12 to 1,234): the row must not move.
const GROWN: Record<string, PageInfoItem['value']> = { open: 1234, overdue: 345, total: '€ 14,200', closed: 12345, average: 16.4, approved: 1098 };
// Long figures: a number that is long once formatted, an amount formatted by the app in `locale`, a date and time with
// spaces, long labels (one of them a single localized word wider than a card); from the sixth item, two account
// numbers with no break point and a status sentence longer than a wide row. A number never breaks; a label wraps
// between words, and inside a word only when the word is wider than the card or the row. While the cards scroll a value
// stays on one line and its card grows to it; a text longer than the row wraps at its spaces.
const long = (locale: DemoArgs['locale']): Record<string, { label?: string; value?: PageInfoItem['value'] }> => ({
  open: { value: 1234567890123 },
  overdue: { label: 'Rechnungseingangsbearbeitung' },
  total: {
    label: 'Total amount, taxes included',
    value: new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(1234567890123.5),
  },
  updated: { label: 'Last update of the figures on this page', value: '9 December 2026, 09:30' },
  average: { label: 'Account', value: 'IT60X0542811101000000123456ABCDEF' },
  owner: {
    label: 'Status',
    value: 'Awaiting approval from the finance department of the regional office in Milan, Italy, before the end of the quarter',
  },
  approved: { label: 'IBAN', value: 'IT60X0542811101000000123456' },
});
const ICONS = [internalIcons.info, internalIcons.warning, internalIcons.success, internalIcons.check];

function demoItems(
  count: number,
  withIcons: boolean,
  values: DemoValues = 'loaded',
  locale?: DemoArgs['locale'],
  labelContent: DemoLabelContent = 'text',
): PageInfoItem[] {
  const longFigures = values === 'long' ? long(locale) : {};
  return FIGURES.slice(0, count).map((figure, i) => {
    const value = values === 'loading' ? null : values === 'grown' ? (GROWN[figure.id] ?? figure.value) : figure.value;
    const texts = { ...figure, value, ...longFigures[figure.id] };
    const item = { ...texts, label: labelContent === 'text' ? texts.label : <DemoLabel text={texts.label} content={labelContent} /> };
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
      options: ['loaded', 'loading', 'grown', 'long'],
      description:
        'Demo: the values as loaded, still loading (absent, shown as a dash) or grown (the row keeps its height), or long (a long number and amount, long labels; from the sixth item, account numbers and a long status text).',
    }),
    labelContent: storyControl({
      control: 'select',
      options: ['text', 'strong', 'div', 'div-strong', 'p', 'span-div'],
      description:
        'Demo: what each `label` renders: its text, text with a `strong`, or a block element around them (a `div`, a `p`, a `div` inside a `span`). In the flat row a block element around the whole label is laid out as inline text.',
    }),
  },
  args: { variant: 'flat', label: 'Summary', locale: 'en-US', itemCount: 4, withIcons: false, containerWidth: 1280, values: 'loaded', labelContent: 'text' },
  render: ({ itemCount, withIcons, containerWidth, values, labelContent, ...rest }) => (
    <div data-testid="frame" style={{ width: containerWidth, maxWidth: '100%' }}>
      <PageInfo {...rest} data-testid="page-info" items={demoItems(itemCount, withIcons, values, rest.locale, labelContent)} />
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
      title={<Title level={1}>Records</Title>}
      info={<PageInfo variant={variant} locale={locale} items={demoItems(4, false)} />}
      filters={<Input aria-label="Search records" placeholder="Search records" />}
    >
      <p style={{ margin: 0 }}>The body of the page.</p>
    </PageLayout>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = canvas.getByRole('heading', { level: 1 });
    const info = canvas.getByRole('list', { name: 'Summary' });
    const filters = canvas.getByRole('textbox', { name: 'Search records' });
    // Row order: title, info, filters.
    await expect(info.getBoundingClientRect().top).toBeGreaterThan(title.getBoundingClientRect().bottom);
    await expect(filters.getBoundingClientRect().top).toBeGreaterThan(info.getBoundingClientRect().bottom);
  },
};
