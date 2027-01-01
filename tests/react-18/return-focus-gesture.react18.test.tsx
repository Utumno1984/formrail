import { act, version } from 'react';
import { createRoot } from 'react-dom/client';
import { DatePicker } from '../../packages/core/src/date-picker/DatePicker';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../../packages/core/src/dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../packages/core/src/menu/Menu';

// #1215 on React 18: with every animation frame held, Escape gives the focus back in its own task.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => undefined;

const CASES = {
  Menu: (
    <Menu>
      <MenuTrigger>opener</MenuTrigger>
      <MenuContent>
        <MenuItem>One</MenuItem>
      </MenuContent>
    </Menu>
  ),
  DatePicker: <DatePicker aria-label="Due date" defaultValue="2026-12-10" />,
  Dialog: (
    <Dialog>
      <DialogTrigger>opener</DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Title</DialogTitle>
      </DialogContent>
    </Dialog>
  ),
};

const press = (key: string) =>
  act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

describe('the return of the focus after Escape, on React 18', () => {
  it.each(Object.entries(CASES))('%s', async (name, element) => {
    expect(version.startsWith('18.')).toBe(true);
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    act(() => root.render(element));
    const opener = container.querySelector('button')!;
    for (let i = 0; i < 2; i += 1) {
      act(() => opener.focus());
      if (name === 'Menu') await press('Enter');
      else act(() => opener.click());
      await settle();
      expect(document.querySelector('[role="menu"], [role="dialog"]')!.contains(document.activeElement)).toBe(true);
      const held = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
      await press('Escape');
      expect(document.activeElement).toBe(opener);
      held.mockRestore();
    }
    act(() => root.unmount());
    container.remove();
  });
});
