// Internal fixture for the width of the rows of a menu shown as a panel (e2e/page-reset-heights.spec.ts): rows the
// application gives the whole width of the list. Not exported from the package, not a documented story, deliberately NOT
// tagged `visual` (geometry fixture, measured in numbers).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Menu, MenuContent, MenuItem, MenuLinkItem, MenuTrigger } from '../menu/Menu';
import { Button } from '../button/Button';

const meta = {
  title: 'Internal/MenuPanelRowFixture',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'padded', controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const BORDER_BOX = { boxSizing: 'border-box' } as const;
const END = <span data-row-end="" style={{ marginInlineStart: 'auto' }}>End</span>;
const ROWS = [
  { id: 'full', className: 'w-full' },
  { id: 'full-long', className: 'w-full', label: 'Assign this record to another person of the team for approval' },
  { id: 'full-max', className: 'w-full max-w-40' },
  { id: 'full-border-box', className: 'w-full', style: BORDER_BOX },
  { id: 'border-box', style: BORDER_BOX },
  { id: 'plain' },
];

/** The direction is the one of the page, as `dir` on `<html>` sets it: the panel is outside the story's root. */
export const WideRows: Story = {
  render: () => (
    <Menu defaultOpen dir={document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'}>
      <MenuTrigger asChild>
        <Button variant="secondary">Actions</Button>
      </MenuTrigger>
      <MenuContent presentation="sheet" title="Actions">
        {ROWS.map(({ id, label = 'Item', ...row }) => (
          <MenuItem key={id} data-row={`item-${id}`} {...row}>
            {label}
            {END}
          </MenuItem>
        ))}
        {ROWS.map(({ id, label = 'Link', ...row }) => (
          <MenuLinkItem key={id} data-row={`link-${id}`} href={`#${id}`} {...row}>
            {label}
            {END}
          </MenuLinkItem>
        ))}
      </MenuContent>
    </Menu>
  ),
};
