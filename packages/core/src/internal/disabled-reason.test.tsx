// #775: the `disabledReason` contract of Button, MenuItem, MenuLinkItem, TabsTrigger and AccordionItem: the control
// stays focusable (where the component allows it), is `aria-disabled`, does nothing when activated, is described by
// the reason and shows it on hover, keyboard focus and tap. A disabled control with no reason warns in development.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../accordion/Accordion';
import { Button } from '../button/Button';
import { Menu, MenuContent, MenuItem, MenuLinkItem, MenuTrigger } from '../menu/Menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs/Tabs';
import { TooltipProvider } from '../tooltip/Tooltip';
import { designWarn, resetDesignWarnings } from './design-warn';
import { joinIds, presentReason } from './disabled-reason';

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetDesignWarnings();
});

const REASON = 'Select at least one record';

/** Every attribute name in the subtree, lower-cased: a prop spread onto the DOM would show up here. */
const attributeNames = (root: Element) =>
  [root, ...root.querySelectorAll('*')].flatMap((node) => node.getAttributeNames().map((name) => name.toLowerCase()));

const designWarnings = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((call) => String(call[0])).filter((text) => text.startsWith('[formrail] design: disabled-reason'));

/** A tap: a touch press, then the click the browser makes of it. */
function tap(node: Element) {
  fireEvent.pointerDown(node, { pointerType: 'touch', button: 0 });
  fireEvent.pointerUp(node, { pointerType: 'touch', button: 0 });
  fireEvent.click(node);
}

describe('helpers', () => {
  it('presentReason: a non-blank string is a reason, unchanged; anything else is absent', () => {
    expect(presentReason(' Busy ')).toBe(' Busy ');
    for (const absent of [undefined, null, '', '   ', '\n\t', 0, false, true, 1, {}, []]) expect(presentReason(absent)).toBeUndefined();
  });

  it('joinIds: in order, without duplicates or blanks; undefined for none', () => {
    expect(joinIds('a', undefined, 'b c', false, null, 'a')).toBe('a b c');
    expect(joinIds(undefined, '', false)).toBeUndefined();
  });

  it('designWarn: the stable prefix and rule id, once per message, silent in production', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    designWarn('disabled-reason', 'one');
    designWarn('disabled-reason', 'one');
    designWarn('disabled-reason', 'two');
    expect(warn.mock.calls.map((c) => c[0])).toEqual(['[formrail] design: disabled-reason: one', '[formrail] design: disabled-reason: two']);
    vi.stubEnv('NODE_ENV', 'production');
    designWarn('disabled-reason', 'three');
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('Button disabledReason', () => {
  it('aria-disabled, no disabled attribute, in the Tab order; the name is unchanged and the reason is the description', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button>Before</Button>
        <Button disabledReason={REASON}>Export</Button>
      </>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toHaveAttribute('disabled');
    expect(button).toHaveAccessibleName('Export');
    expect(button).toHaveAccessibleDescription(REASON);
    await user.tab();
    await user.tab();
    expect(button).toHaveFocus();
  });

  it('click, Enter and Space never call onClick; a submit button submits nothing', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" disabledReason={REASON} onClick={onClick}>
          Export
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    await user.click(button);
    button.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('the same node before and after the reason appears, the focus stays on it, and the reason is then its description', async () => {
    function Host() {
      const [reason, setReason] = useState<string | undefined>(undefined);
      return (
        <>
          <Button disabledReason={reason} onClick={() => setReason(REASON)}>
            Export
          </Button>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Host />);
    const before = screen.getByRole('button', { name: 'Export' });
    expect(before).not.toHaveAttribute('aria-disabled');
    expect(before).not.toHaveAttribute('aria-describedby');
    await user.click(before);
    const after = screen.getByRole('button', { name: 'Export' });
    expect(after).toBe(before);
    expect(after).toHaveFocus();
    expect(after).toHaveAttribute('aria-disabled', 'true');
    expect(after).toHaveAccessibleDescription(REASON);
  });

  it('a blank reason counts as none: an enabled button, or the native disabled one with disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(
      <Button disabledReason="   " onClick={onClick}>
        Export
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    expect(button).not.toHaveAttribute('aria-disabled');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button disabled disabledReason="" onClick={onClick}>
        Export
      </Button>,
    );
    expect(button).toBeDisabled();
  });

  it('disabled together with disabledReason: the reason wins (focusable) and a development warning explains it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Button disabled disabledReason={REASON}>
        Export
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/both `disabled` and `disabledReason`/);
  });

  it('a Button on its own never warns about a missing reason (that is the action blocks’ check)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<Button disabled>Export</Button>);
    expect(warn).not.toHaveBeenCalled();
  });

  it('your aria-describedby is kept, after the reason', () => {
    render(
      <>
        <span id="hint">Exports a CSV file</span>
        <Button disabledReason={REASON} aria-describedby="hint">
          Export
        </Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Export' })).toHaveAccessibleDescription(`${REASON} Exports a CSV file`);
  });

  it('asChild link: aria-disabled on the link, still a tab stop, described; a click does not navigate', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button asChild disabledReason={REASON} onClick={onClick}>
        <a href="#details">Details</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Details' });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link).not.toHaveAttribute('tabindex');
    expect(link).toHaveAccessibleDescription(REASON);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    await user.click(link);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('the asChild child of a MenuTrigger: a click, Enter, Space, ArrowDown and ArrowUp never open the menu; a tab stop with its hint', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Menu onOpenChange={onOpenChange}>
        <MenuTrigger asChild>
          <Button disabledReason={REASON}>Export</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={() => {}}>As CSV</MenuItem>
        </MenuContent>
      </Menu>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    await user.tab();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(REASON);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(REASON);
    for (const key of ['{Enter}', ' ', '{ArrowDown}', '{ArrowUp}']) {
      await user.keyboard(key);
      expect(screen.queryByRole('menu')).toBeNull();
    }
    await user.click(button);
    act(() => tap(button));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('the handlers that start an action are not called; the other keys still reach yours (a roving group keeps moving)', async () => {
    const user = userEvent.setup();
    const handlers = { onPointerDown: vi.fn(), onMouseDown: vi.fn(), onKeyDown: vi.fn(), onKeyUp: vi.fn() };
    render(
      <>
        <Button disabledReason={REASON} {...handlers}>
          Export
        </Button>
        <Button disabledReason={REASON} aria-haspopup="menu" {...handlers}>
          More
        </Button>
        <Button asChild disabledReason={REASON} {...handlers}>
          <a href="#details">Details</a>
        </Button>
      </>,
    );
    const keyed = () => handlers.onKeyDown.mock.calls.map(([event]) => (event as { key: string }).key);
    const released = () => handlers.onKeyUp.mock.calls.map(([event]) => (event as { key: string }).key);
    // A plain button: Enter and Space activate it; the arrows are a roving group's (not an activation).
    screen.getByRole('button', { name: 'Export' }).focus();
    await user.keyboard('{Enter}{ }{ArrowRight}{ArrowDown}{Home}');
    expect(keyed()).toEqual(['ArrowRight', 'ArrowDown', 'Home']);
    expect(released()).toEqual(['ArrowRight', 'ArrowDown', 'Home']);
    // A button that opens a popup (menu button, combobox): ArrowDown and ArrowUp open it, so they are held back too.
    handlers.onKeyDown.mockClear();
    handlers.onKeyUp.mockClear();
    screen.getByRole('button', { name: 'More' }).focus();
    await user.keyboard('{Enter}{ }{ArrowDown}{ArrowUp}{ArrowRight}');
    expect(keyed()).toEqual(['ArrowRight']);
    expect(released()).toEqual(['ArrowRight']);
    // The asChild link, the same.
    handlers.onKeyDown.mockClear();
    screen.getByRole('link', { name: 'Details' }).focus();
    await user.keyboard('{Enter}{ArrowRight}');
    expect(keyed()).toEqual(['ArrowRight']);
    for (const name of ['Export', 'More']) await user.click(screen.getByRole('button', { name }));
    await user.click(screen.getByRole('link', { name: 'Details' }));
    expect(handlers.onPointerDown).not.toHaveBeenCalled();
    expect(handlers.onMouseDown).not.toHaveBeenCalled();
  });

  it('an available button still receives every handler', async () => {
    const user = userEvent.setup();
    const handlers = { onPointerDown: vi.fn(), onMouseDown: vi.fn(), onKeyDown: vi.fn(), onKeyUp: vi.fn() };
    render(
      <Button disabledReason={undefined} aria-haspopup="menu" {...handlers}>
        Export
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Export' });
    await user.click(button);
    await user.keyboard('{Enter}{ArrowDown}');
    expect(handlers.onPointerDown).toHaveBeenCalledTimes(1);
    expect(handlers.onMouseDown).toHaveBeenCalledTimes(1);
    expect(handlers.onKeyDown.mock.calls.map(([event]) => (event as { key: string }).key)).toEqual(['Enter', 'ArrowDown']);
  });

  it('tooltip: never at mount, opens on keyboard focus with the reason, follows a changed reason', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TooltipProvider delayDuration={0}>
        <Button disabledReason={REASON}>Export</Button>
      </TooltipProvider>,
    );
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(REASON);
    rerender(
      <TooltipProvider delayDuration={0}>
        <Button disabledReason="Select at most 100 records">Export</Button>
      </TooltipProvider>,
    );
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Select at most 100 records'));
    // Described once, by its own description: the tooltip adds no second reference while open.
    expect(screen.getByRole('button', { name: 'Export' })).toHaveAccessibleDescription('Select at most 100 records');
  });

  it('a tap opens the tooltip and runs nothing; a tap on an enabled button opens nothing', async () => {
    const onClick = vi.fn();
    render(
      <TooltipProvider delayDuration={0}>
        <Button disabledReason={REASON} onClick={onClick}>
          Export
        </Button>
        <Button disabledReason={undefined} onClick={onClick}>
          Import
        </Button>
      </TooltipProvider>,
    );
    act(() => tap(screen.getByRole('button', { name: 'Import' })));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => tap(screen.getByRole('button', { name: 'Export' })));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(REASON);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('no leak: the prop is never an attribute, and a button without it is unchanged (no tooltip state, no description)', () => {
    const { container } = render(
      <>
        <Button disabledReason={REASON}>Export</Button>
        <Button>Plain</Button>
      </>,
    );
    expect(attributeNames(container)).not.toContain('disabledreason');
    const plain = screen.getByRole('button', { name: 'Plain' });
    expect(plain.getAttributeNames().sort()).toEqual(['class', 'type']);
    expect(screen.getByRole('button', { name: 'Export' })).not.toHaveAttribute('data-state');
  });
});

describe('MenuItem / MenuLinkItem disabledReason', () => {
  function Demo({ onArchive, onNavigate }: { onArchive?: () => void; onNavigate?: () => void }) {
    return (
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabledReason="Only completed items can be archived" onSelect={onArchive}>
            Archive
          </MenuItem>
          <MenuItem>Rename</MenuItem>
          <MenuLinkItem href="/billing" disabledReason="Only workspace owners can see billing" onNavigate={onNavigate}>
            Billing
          </MenuLinkItem>
        </MenuContent>
      </Menu>
    );
  }

  it('opening focuses the first available item; the arrows reach the item with a reason; its name and description', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    screen.getByRole('button', { name: 'Actions' }).focus();
    await user.keyboard('{Enter}');
    const rename = await screen.findByRole('menuitem', { name: 'Rename' });
    await waitFor(() => expect(rename).toHaveFocus());
    await user.keyboard('{ArrowUp}');
    const archive = screen.getByRole('menuitem', { name: 'Archive' });
    expect(archive).toHaveFocus();
    expect(archive).toHaveAttribute('aria-disabled', 'true');
    expect(archive).not.toHaveAttribute('data-disabled');
    expect(archive).toHaveAccessibleName('Archive');
    expect(archive).toHaveAccessibleDescription('Only completed items can be archived');
    // The secondary text is inside the item.
    expect(archive).toHaveTextContent('ArchiveOnly completed items can be archived');
  });

  it('Enter, Space and a click never call onSelect, and the menu stays open', async () => {
    const user = userEvent.setup();
    const onArchive = vi.fn();
    render(<Demo onArchive={onArchive} />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const archive = await screen.findByRole('menuitem', { name: 'Archive' });
    archive.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    await user.click(archive);
    expect(onArchive).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('MenuLinkItem: no href, reachable, described, never navigates', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<Demo onNavigate={onNavigate} />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const billing = await screen.findByRole('menuitem', { name: 'Billing' });
    expect(billing).not.toHaveAttribute('href');
    expect(billing).toHaveAttribute('aria-disabled', 'true');
    expect(billing).toHaveAccessibleDescription('Only workspace owners can see billing');
    screen.getByRole('menuitem', { name: 'Rename' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(billing).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.click(billing);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('only items with no available sibling get the focus at opening', async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabledReason="Nothing to archive">Archive</MenuItem>
        </MenuContent>
      </Menu>,
    );
    screen.getByRole('button', { name: 'Actions' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Archive' })).toHaveFocus());
  });

  it('disabled with no reason: one design warning naming the item, also when the menu opens again; none in production', async () => {
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabled>Archive</MenuItem>
          <MenuItem disabled disabledReason="Not now">
            Merge
          </MenuItem>
          <MenuLinkItem href="/billing" disabled>
            Billing
          </MenuLinkItem>
        </MenuContent>
      </Menu>,
    );
    const trigger = screen.getByRole('button', { name: 'Actions' });
    await user.click(trigger);
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await user.click(trigger);
    await screen.findByRole('menu');
    const warnings = designWarnings(warn);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/<MenuItem> "Archive" is disabled with no disabledReason/);
    expect(warnings[1]).toMatch(/<MenuLinkItem> "Billing" is disabled with no disabledReason/);
  });

  it('no warning in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabled>Archive</MenuItem>
        </MenuContent>
      </Menu>,
    );
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await screen.findByRole('menu');
    expect(warn).not.toHaveBeenCalled();
  });

  it('no leak, and a disabled item without a reason is unchanged (skipped, data-disabled)', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabledReason="Not now">Archive</MenuItem>
          <MenuItem disabled>Merge</MenuItem>
          <MenuItem>Rename</MenuItem>
        </MenuContent>
      </Menu>,
    );
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const menu = await screen.findByRole('menu');
    expect(attributeNames(menu)).not.toContain('disabledreason');
    const merge = screen.getByRole('menuitem', { name: 'Merge' });
    expect(merge).toHaveAttribute('data-disabled');
    expect(merge).not.toHaveAttribute('aria-describedby');
  });
});

describe('TabsTrigger disabledReason', () => {
  function Demo({ onValueChange }: { onValueChange?: (v: string) => void }) {
    return (
      <TooltipProvider delayDuration={0}>
        <Tabs defaultValue="a" onValueChange={onValueChange}>
          <TabsList aria-label="Sections">
            <TabsTrigger value="a">Overview</TabsTrigger>
            <TabsTrigger value="b" disabledReason="Available once the invoice is saved">
              Details
            </TabsTrigger>
            <TabsTrigger value="c">History</TabsTrigger>
          </TabsList>
          <TabsContent value="a">A</TabsContent>
          <TabsContent value="b">B</TabsContent>
          <TabsContent value="c">C</TabsContent>
        </Tabs>
      </TooltipProvider>
    );
  }

  it('aria-disabled (not disabled), described by its reason, the name unchanged; the list gets no description', () => {
    render(<Demo />);
    const details = screen.getByRole('tab', { name: 'Details' });
    expect(details).toHaveAttribute('aria-disabled', 'true');
    expect(details).not.toHaveAttribute('disabled');
    expect(details).toHaveAttribute('data-disabled');
    expect(details).toHaveAccessibleName('Details');
    expect(details).toHaveAccessibleDescription('Available once the invoice is saved');
    // The tab is reachable and explains itself: nothing is added to the list.
    expect(screen.getByRole('tablist', { name: 'Sections' })).not.toHaveAttribute('aria-describedby');
    // The selected tab keeps its own data-state (the hint writes none).
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('data-state', 'active');
    expect(details).toHaveAttribute('data-state', 'inactive');
  });

  it('a stop of the arrow keys: the focus reaches it, the hint shows, nothing is selected; Enter and Space do nothing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Demo onValueChange={onValueChange} />);
    const overview = screen.getByRole('tab', { name: 'Overview' });
    const details = screen.getByRole('tab', { name: 'Details' });
    await user.tab();
    expect(overview).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(details).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Available once the invoice is saved');
    // Automatic activation selects a focused tab: not this one.
    expect(details).toHaveAttribute('aria-selected', 'false');
    expect(overview).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(details).toHaveAttribute('aria-selected', 'false');
    expect(onValueChange).not.toHaveBeenCalled();
    // The tab stop stays on the selected tab.
    expect(details).toHaveAttribute('tabindex', '-1');
    expect(overview).toHaveAttribute('tabindex', '0');
    // On to the next tab: the hint goes, and that one is selected.
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(onValueChange).toHaveBeenLastCalledWith('c');
    // And back: a stop on the way left too.
    await user.keyboard('{ArrowLeft}');
    expect(details).toHaveFocus();
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it('never selected by a click or a tap, also in manual activation', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs defaultValue="a" activationMode="manual" onValueChange={onValueChange}>
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">Overview</TabsTrigger>
          <TabsTrigger value="b" disabledReason="Later">
            Details
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const details = screen.getByRole('tab', { name: 'Details' });
    await user.click(details);
    act(() => tap(details));
    details.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(details).toHaveAttribute('aria-selected', 'false');
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a plain disabled tab is still skipped by the arrow keys', async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">Overview</TabsTrigger>
          <TabsTrigger value="b" disabled>
            Details
          </TabsTrigger>
          <TabsTrigger value="c" disabledReason="Later">
            History
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus();
  });

  it('the hint shows on hover and on a tap, never at mount, and Escape hides it', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    expect(screen.queryByRole('tooltip')).toBeNull();
    const details = screen.getByRole('tab', { name: 'Details' });
    act(() => tap(details));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Available once the invoice is saved');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    await user.hover(details);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Available once the invoice is saved');
  });

  it('your aria-describedby on the tab is kept, after the reason', () => {
    render(
      <>
        <span id="extra">Three sections</span>
        <Tabs defaultValue="a">
          <TabsList aria-label="Sections">
            <TabsTrigger value="a">Overview</TabsTrigger>
            <TabsTrigger value="b" disabledReason="Later" aria-describedby="extra">
              Details
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </>,
    );
    expect(screen.getByRole('tab', { name: 'Details' })).toHaveAccessibleDescription('Later Three sections');
  });

  it('disabled with no reason: one design warning naming the tab; no leak of the prop', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { container } = render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">Overview</TabsTrigger>
          <TabsTrigger value="b" disabled>
            Details
          </TabsTrigger>
          <TabsTrigger value="c" disabledReason="Later">
            History
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const warnings = designWarnings(warn);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/<TabsTrigger value="b"> "Details" is disabled with no disabledReason/);
    expect(attributeNames(container)).not.toContain('disabledreason');
    // A disabled tab with no reason is unchanged: the `disabled` attribute.
    expect(screen.getByRole('tab', { name: 'Details' })).toBeDisabled();
  });
});

describe('AccordionItem disabledReason', () => {
  function Demo({ onValueChange }: { onValueChange?: (v: string) => void }) {
    return (
      <TooltipProvider delayDuration={0}>
        <Accordion type="single" onValueChange={onValueChange}>
          <AccordionItem value="details">
            <AccordionTrigger>Invoice details</AccordionTrigger>
            <AccordionContent>Details</AccordionContent>
          </AccordionItem>
          <AccordionItem value="shipping" disabledReason="Available once a delivery address is set">
            <AccordionTrigger>Shipping</AccordionTrigger>
            <AccordionContent>Shipping</AccordionContent>
          </AccordionItem>
          <AccordionItem value="billing">
            <AccordionTrigger>Billing</AccordionTrigger>
            <AccordionContent>Billing</AccordionContent>
          </AccordionItem>
        </Accordion>
      </TooltipProvider>
    );
  }

  it('the trigger is aria-disabled, in the Tab order, described by the reason; the name unchanged', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    const shipping = screen.getByRole('button', { name: 'Shipping' });
    expect(shipping).toHaveAttribute('aria-disabled', 'true');
    expect(shipping).not.toBeDisabled();
    expect(shipping).toHaveAccessibleName('Shipping');
    expect(shipping).toHaveAccessibleDescription('Available once a delivery address is set');
    await user.tab();
    await user.tab();
    expect(shipping).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Available once a delivery address is set');
  });

  it('a click, Enter and Space never toggle it; a stop of the arrow keys, with the hint on keyboard focus', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Demo onValueChange={onValueChange} />);
    const shipping = screen.getByRole('button', { name: 'Shipping' });
    await user.click(shipping);
    shipping.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(shipping).toHaveAttribute('aria-expanded', 'false');
    expect(onValueChange).not.toHaveBeenCalled();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Billing' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.keyboard('{ArrowUp}');
    expect(shipping).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Available once a delivery address is set');
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('button', { name: 'Invoice details' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(shipping).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a plain disabled item is still skipped by the arrow keys', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <Accordion type="single">
        <AccordionItem value="details">
          <AccordionTrigger>Invoice details</AccordionTrigger>
        </AccordionItem>
        <AccordionItem value="shipping" disabled>
          <AccordionTrigger>Shipping</AccordionTrigger>
        </AccordionItem>
        <AccordionItem value="billing" disabledReason="Later">
          <AccordionTrigger>Billing</AccordionTrigger>
        </AccordionItem>
      </Accordion>,
    );
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Billing' })).toHaveFocus();
  });

  it('a tap opens the tooltip and toggles nothing', async () => {
    render(<Demo />);
    const shipping = screen.getByRole('button', { name: 'Shipping' });
    act(() => tap(shipping));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Available once a delivery address is set');
    expect(shipping).toHaveAttribute('aria-expanded', 'false');
  });

  it('disabled with no reason: one design warning naming the item; no leak; the whole accordion disabled ignores reasons', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { container, rerender } = render(
      <Accordion type="multiple">
        <AccordionItem value="details" disabled>
          <AccordionTrigger>Invoice details</AccordionTrigger>
        </AccordionItem>
        <AccordionItem value="shipping" disabledReason="Later">
          <AccordionTrigger>Shipping</AccordionTrigger>
        </AccordionItem>
      </Accordion>,
    );
    const warnings = designWarnings(warn);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/<AccordionItem value="details"> "Invoice details" is disabled with no disabledReason/);
    expect(attributeNames(container)).not.toContain('disabledreason');
    expect(screen.getByRole('button', { name: 'Invoice details' })).toBeDisabled();
    rerender(
      <Accordion type="multiple" disabled>
        <AccordionItem value="shipping" disabledReason="Later">
          <AccordionTrigger>Shipping</AccordionTrigger>
        </AccordionItem>
      </Accordion>,
    );
    expect(screen.getByRole('button', { name: 'Shipping' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Shipping' })).not.toHaveAttribute('aria-describedby');
  });
});
