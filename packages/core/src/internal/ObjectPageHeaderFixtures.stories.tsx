// Internal fixture for the condensed header of the Object Page (e2e/object-page-condensed-header.spec.ts): a menu opened
// from the `status` of the header. Not exported from the package, not a documented story, not photographed.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';

const meta = {
  title: 'Internal/ObjectPageHeaderFixtures',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The menu is anchored to its trigger, which the condensed header of a phone puts out of sight without the focus in it. */
export const MenuInStatus: Story = {
  render: () => (
    <div style={{ height: '100dvh' }}>
      <ObjectPage>
        <ObjectPageHeader
          title="Record with a name that takes quite a few lines of a phone, as it is the name of the whole group"
          subtitle="Batch 42"
          status={
            <Menu>
              <MenuTrigger asChild>
                <Button variant="secondary">Pending</Button>
              </MenuTrigger>
              <MenuContent presentation="menu" align="start">
                <MenuItem>Approve</MenuItem>
                <MenuItem>Reject</MenuItem>
              </MenuContent>
            </Menu>
          }
          actions={<Button variant="primary">Back to list</Button>}
        />
        {['General', 'Details', 'Notes'].map((title) => (
          <ObjectPageSection key={title} id={title.toLowerCase()} title={title}>
            <div style={{ height: 400 }}>{title}</div>
          </ObjectPageSection>
        ))}
      </ObjectPage>
    </div>
  ),
};
