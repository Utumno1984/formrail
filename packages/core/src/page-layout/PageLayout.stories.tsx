import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { addons } from 'storybook/preview-api';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage } from '../breadcrumb/Breadcrumb';
import { Button } from '../button/Button';
import { Input } from '../input/Input';
import { exampleStory } from '../internal/example-story';
import { CLASS_NAME_ARG, storyControl, withoutControls } from '../internal/story-docs';
import { Title } from '../typography/Title';
import { PageLayout, type PageLayoutProps } from './PageLayout';

interface DemoArgs extends PageLayoutProps {
  withBreadcrumbs: boolean;
  withActions: boolean;
  withInfo: boolean;
  withFilters: boolean;
  withFooter: boolean;
  height: 'none' | '480px';
  onExport: () => void;
  onCreate: () => void;
}

const LINES = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the body, which is as long as the page needs.`);
const TEXT: CSSProperties = { margin: 0 };

const meta: Meta<DemoArgs> = {
  title: 'Floorplans/Page Layout',
  component: PageLayout as never,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    // The slots are filled by the demo.
    ...withoutControls('breadcrumbs', 'title', 'actions', 'info', 'filters', 'footer', 'children'),
    className: CLASS_NAME_ARG,
    withBreadcrumbs: storyControl({ control: 'boolean', description: 'Fills the `breadcrumbs` slot.' }),
    withActions: storyControl({ control: 'boolean', description: 'Fills the `actions` slot.' }),
    withInfo: storyControl({ control: 'boolean', description: 'Fills the `info` slot.' }),
    withFilters: storyControl({ control: 'boolean', description: 'Fills the `filters` slot.' }),
    withFooter: storyControl({ control: 'boolean', description: 'Fills the `footer` slot.' }),
    height: storyControl({
      control: 'select',
      options: ['none', '480px'],
      description: 'Height of the parent: `none` is the normal flow (the page scrolls), `480px` a bounded parent (only the body scrolls).',
    }),
    onExport: { control: false, table: { disable: true } },
    onCreate: { control: false, table: { disable: true } },
  },
  args: {
    withBreadcrumbs: true,
    withActions: true,
    withInfo: true,
    withFilters: true,
    withFooter: true,
    height: 'none',
    onExport: fn(),
    onCreate: fn(),
  },
  render: ({ withBreadcrumbs, withActions, withInfo, withFilters, withFooter, height, onExport, onCreate, children, ...rest }) => {
    const bounded = height !== 'none';
    return (
      // The layout has no margin of its own: the demo gives it one, like the main area of an app shell.
      // A bounded parent shows its limit with an outline (it takes no space, so the layout keeps the height measured).
      <div style={{ boxSizing: 'border-box', padding: 16, height: bounded ? height : undefined, outline: bounded ? '1px dashed #6b7280' : undefined, outlineOffset: -1 }}>
        <PageLayout
          {...rest}
          data-testid="layout"
          breadcrumbs={
            withBreadcrumbs ? (
              <Breadcrumb>
                <BreadcrumbItem>
                  <BreadcrumbLink href="#home" onClick={(event) => event.preventDefault()}>
                    Home
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbItem>
                  <BreadcrumbPage>Reports</BreadcrumbPage>
                </BreadcrumbItem>
              </Breadcrumb>
            ) : undefined
          }
          title={<Title level={1}>Reports</Title>}
          actions={
            withActions ? (
              <>
                <Button variant="secondary" onClick={onExport}>
                  Export
                </Button>
                <Button onClick={onCreate}>Create</Button>
              </>
            ) : undefined
          }
          info={withInfo ? <p style={TEXT} data-testid="info">24 reports, last updated today</p> : undefined}
          filters={withFilters ? <Input data-testid="filters" aria-label="Search reports" placeholder="Search reports" /> : undefined}
          footer={withFooter ? <a href="#end" data-testid="footer">End of the list</a> : undefined}
        >
          {children !== undefined ? (
            children
          ) : bounded ? (
            <div data-testid="body" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              <a href="#body">Body link</a>
              {LINES.map((line) => (
                <p key={line} style={TEXT}>
                  {line}
                </p>
              ))}
            </div>
          ) : (
            <div data-testid="body">
              <a href="#body">Body link</a>
              {LINES.slice(0, 6).map((line) => (
                <p key={line} style={TEXT}>
                  {line}
                </p>
              ))}
            </div>
          )}
        </PageLayout>
      </div>
    );
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('PageLayout.example.tsx', {}, { layout: 'padded' }) };

// Changes the args of the running story, as the Controls panel does (the story is not re-mounted).
function setArgs(storyId: string, updatedArgs: Partial<DemoArgs>): void {
  addons.getChannel().emit('updateStoryArgs', { storyId, updatedArgs });
}

const NO_CONTROLS = { controls: { disable: true } };

/**
 * Every slot filled. The play hides the info and filters slots through the args and checks that the body moves up
 * by exactly their height plus their gaps and that no empty wrapper is laid out, then restores them and tabs through
 * the slots in order.
 */
export const AllSlots: Story = {
  tags: ['visual', 'playground'],
  play: async ({ canvasElement, id }) => {
    const canvas = within(canvasElement);
    const layout = canvas.getByTestId('layout');
    const bodyTop = () => canvas.getByTestId('body').getBoundingClientRect().top;
    const gap = parseFloat(getComputedStyle(layout).rowGap);
    const before = bodyTop();
    const saved = canvas.getByTestId('info').getBoundingClientRect().height + canvas.getByTestId('filters').getBoundingClientRect().height + 2 * gap;

    setArgs(id, { withInfo: false, withFilters: false });
    await waitFor(() => expect(canvas.queryByTestId('info')).toBeNull());
    await expect(Math.abs(bodyTop() - (before - saved))).toBeLessThan(1);
    // No empty wrapper is laid out: every child of the root that is still there has a real height.
    for (const row of Array.from(layout.children)) await expect(row.getBoundingClientRect().height).toBeGreaterThan(0);

    setArgs(id, { withInfo: true, withFilters: true });
    await waitFor(() => expect(canvas.getByTestId('info')).toBeInTheDocument());
    await expect(Math.abs(bodyTop() - before)).toBeLessThan(1);

    await userEvent.tab();
    await expect(canvas.getByRole('link', { name: 'Home' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Export' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Create' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByTestId('filters')).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('link', { name: 'Body link' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByTestId('footer')).toHaveFocus();
    // The baselines show the state of the page, not the focus ring of the last stop.
    (document.activeElement as HTMLElement | null)?.blur();
  },
};

/** Only the title and the body: two rows, no gap left for the other slots. */
export const TitleAndBodyOnly: Story = {
  tags: ['visual'],
  parameters: NO_CONTROLS,
  args: { withBreadcrumbs: false, withActions: false, withInfo: false, withFilters: false, withFooter: false },
  play: async ({ canvasElement }) => {
    const layout = within(canvasElement).getByTestId('layout');
    await expect(layout.children).toHaveLength(2);
  },
};

/** A bounded parent: the header rows and the footer keep their place, only the body scrolls. */
export const BoundedHeight: Story = {
  tags: ['visual'],
  args: { height: '480px' },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement).getByTestId('body');
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    await expect(document.scrollingElement!.scrollHeight).toBeLessThanOrEqual(document.scrollingElement!.clientHeight);
  },
};

/** The normal flow of the document: the layout takes its content height and the page scrolls. */
export const FlowLayout: Story = {
  // A body longer than any window: the document scrolls, the layout itself does not.
  args: {
    height: 'none',
    children: (
      <div data-testid="body">
        <a href="#body">Body link</a>
        {LINES.map((line) => (
          <p key={line} style={{ margin: 0, paddingBlock: 12 }}>
            {line}
          </p>
        ))}
      </div>
    ),
  },
  parameters: NO_CONTROLS,
  play: async ({ canvasElement }) => {
    const layout = within(canvasElement).getByTestId('layout');
    await expect(layout.getBoundingClientRect().height).toBeGreaterThan(0);
    await expect(layout.scrollHeight).toBeLessThanOrEqual(layout.clientHeight + 1);
    const page = document.scrollingElement!;
    await expect(page.scrollHeight).toBeGreaterThan(page.clientHeight);
  },
};
