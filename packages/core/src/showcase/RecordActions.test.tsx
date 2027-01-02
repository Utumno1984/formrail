import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { RecordActions } from './RecordActions';

// #1185: the destructive action of a record page, alone in its header and with others.
afterEach(cleanup);

const remove = () => ({ id: 'delete', label: 'Delete', tone: 'danger' as const, onSelect: vi.fn() });
const page = (items: Parameters<typeof RecordActions>[0]['items']) => (
  <ObjectPage>
    <ObjectPageHeader title="Record" actions={<RecordActions items={items} />} />
  </ObjectPage>
);

it('alone it is a plain button, with no menu; with another action it is behind "⋯", as destructive', async () => {
  const action = remove();
  const { rerender } = render(page([action]));
  const button = screen.getByRole('button', { name: 'Delete' });
  expect(button).not.toHaveClass('rop-btn-danger');
  expect(screen.queryByRole('button', { name: /^More actions/ })).toBeNull();
  await userEvent.click(button);
  expect(action.onSelect).toHaveBeenCalledTimes(1);

  rerender(page([action, { id: 'copy', label: 'Copy', onSelect: () => undefined }]));
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'More actions, 1' }));
  const item = screen.getByRole('menuitem', { name: 'Delete' });
  // The bin of a destructive item.
  expect(item.querySelector('svg')).not.toBeNull();
  await userEvent.click(item);
  expect(action.onSelect).toHaveBeenCalledTimes(2);
});

it('with no action nothing is rendered', () => {
  render(page([]));
  expect(screen.queryByRole('toolbar')).toBeNull();
});
