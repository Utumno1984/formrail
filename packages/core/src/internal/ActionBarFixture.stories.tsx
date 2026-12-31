// Internal fixture of the ActionBar whose actions change while its menu is open: a click on a button of the page would
// close the menu, so the page sends an event with the new actions. Driven by `e2e/action-bar.spec.ts`. No play function.
import { StrictMode, useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ActionBar, type ActionBarAction } from '../action-bar/ActionBar';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';

type Item = Omit<ActionBarAction, 'onSelect'>;

const ITEMS: Item[] = ['Duplicate', 'Export', 'Archive', 'Publish', 'Share'].map((label) => ({ id: label.toLowerCase(), label }));

interface FixtureArgs {
  onAction: (id: string) => void;
}

function ActionBarFixture({ onAction }: FixtureArgs) {
  const [items, setItems] = useState(ITEMS);
  const [asked, setAsked] = useState(false);
  const [action, setAction] = useState('');
  useEffect(() => {
    const change = (event: Event) => setItems((event as CustomEvent<Item[]>).detail);
    window.addEventListener('fixture-actions', change);
    return () => window.removeEventListener('fixture-actions', change);
  }, []);
  const select = (id: string) => {
    onAction(id);
    setAction(id);
    setAsked(true);
  };
  return (
    <StrictMode>
      <div data-testid="container" style={{ width: 330, maxWidth: '100%' }}>
        <ActionBar aria-label="Record actions" actions={items.map((item) => ({ ...item, onSelect: () => select(item.id) }))} />
      </div>
      <Dialog open={asked} onOpenChange={setAsked}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Are you sure? ({action})</DialogTitle>
        </DialogContent>
      </Dialog>
    </StrictMode>
  );
}

const meta = {
  title: 'Internal/ActionBarFixture',
  component: ActionBarFixture,
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'padded' },
  args: { onAction: fn() },
} satisfies Meta<FixtureArgs>;

export default meta;

export const Changing: StoryObj<typeof meta> = {};
