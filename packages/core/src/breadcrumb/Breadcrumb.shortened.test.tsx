import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, forwardRef, useLayoutEffect, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLineLayout } from '../../test/helpers/line-layout';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage } from './Breadcrumb';

// 10px per letter, the separator of every item and the "…" included ("›Home" 50, "›…" 20).
let page: ReturnType<typeof stubLineLayout>;
beforeEach(() => {
  page = stubLineLayout('ol', 1000);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const Link = ({ label, children }: { label: string; children?: ReactNode }) => (
  <BreadcrumbItem>
    <BreadcrumbLink href={`#${label}`}>{children ?? label}</BreadcrumbLink>
  </BreadcrumbItem>
);
const Page = () => (
  <BreadcrumbItem>
    <BreadcrumbPage>Page</BreadcrumbPage>
  </BreadcrumbItem>
);
/** Home 50, Aaaa 50, Bbbb 50, Cccc 50, Page 50: 250 in all. */
const Path = ({ path = ['Home', 'Aaaa', 'Bbbb', 'Cccc'], ...props }: Parameters<typeof Breadcrumb>[0] & { path?: string[] }) => (
  <Breadcrumb {...props}>
    {path.map((label) => (
      <Link key={label} label={label} />
    ))}
    <Page />
  </Breadcrumb>
);
const list = () => [...document.querySelectorAll('ol > li')].map((li) => li.textContent!.slice(1));
const more = () => screen.getByRole('button', { name: 'Show hidden path items' });
const menu = () => screen.getAllByRole('menuitem').map((item) => item.textContent);

describe('Breadcrumb that does not fit', () => {
  it('fits: the page is the one of always', () => {
    const { container } = render(<Path />);
    const before = container.innerHTML;
    expect(list()).toEqual(['Home', 'Aaaa', 'Bbbb', 'Cccc', 'Page']);
    page.resizeTo(250);
    expect(container.innerHTML).toBe(before);
    expect(container.querySelector('[style], [data-rop-overflow-more], button')).toBeNull();
    expect(container.querySelector('nav')!.classList.contains('w-full')).toBe(false);
    expect(renderToString(<Path />)).not.toContain('button');
  });

  it('does not fit: the middle items go together, then the parent', async () => {
    render(<Path />);
    page.resizeTo(249);
    expect(list()).toEqual(['Home', '…', 'Cccc', 'Page']);
    expect(more().getAttribute('aria-haspopup')).toBe('menu');
    page.resizeTo(170); // 50 + 20 + 50 + 50
    expect(list()).toEqual(['Home', '…', 'Cccc', 'Page']);
    page.resizeTo(169);
    expect(list()).toEqual(['Home', '…', 'Page']);
    page.resizeTo(10);
    expect(list()).toEqual(['Home', '…', 'Page']);
    expect(screen.getByRole('navigation').classList.contains('w-full')).toBe(true);
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    await userEvent.click(more());
    expect(menu()).toEqual(['Aaaa', 'Bbbb', 'Cccc']);
    expect(screen.getByRole('menuitem', { name: 'Bbbb' }).getAttribute('href')).toBe('#Bbbb');
    expect(document.querySelector('[role="menu"] li, [role="menu"] [data-rop-breadcrumb-separator]')).toBeNull();
  });

  it('three items are never shortened', () => {
    page.resizeTo(10);
    render(
      <Breadcrumb>
        <Link label="Home" />
        <Link label="Aaaa" />
        <Page />
      </Breadcrumb>,
    );
    expect(list()).toEqual(['Home', 'Aaaa', 'Page']);
  });

  it('four items: the second goes first, then the parent', () => {
    page.resizeTo(199);
    render(
      <Breadcrumb>
        <>
          <Link label="Home" />
          <Link label="Aaaa" />
        </>
        {false}
        <Link label="Bbbb" />
        <Page />
      </Breadcrumb>,
    );
    expect(list()).toEqual(['Home', '…', 'Bbbb', 'Page']);
    page.resizeTo(169);
    expect(list()).toEqual(['Home', '…', 'Page']);
  });

  it('only the first item and the current page are cut on a shortened line: the first before, a short one not at all', () => {
    page.resizeTo(100);
    const classes = () => [...document.querySelectorAll('ol > li')].map((li) => /shrink-\[9999\]/.test(li.className));
    const { rerender } = render(<Path />);
    expect(classes()).toEqual([true, false, true]); // the class acts on the first child alone
    expect(document.querySelector('ol > li')!.className).toContain('min-w-min');
    rerender(
      <Breadcrumb>
        <Link label="Home page" />
        <Link label="Aaaa" />
        <Link label="Bbbb" />
        <Page />
      </Breadcrumb>,
    );
    expect(document.querySelector('ol > li')!.className).toContain('min-w-[10ch]');
    page.resizeTo(1000);
    expect(classes()).not.toContain(true);
  });

  it('labels.more names the button', () => {
    page.resizeTo(100);
    render(<Path labels={{ more: 'Altri' }} />);
    expect(screen.getByRole('button', { name: 'Altri' })).toBeTruthy();
    expect(screen.getByRole('navigation').getAttributeNames().sort()).toEqual(['aria-label', 'class']);
  });

  it('measures again when an item changes, and an item that is no link is plain text in the menu', async () => {
    page.resizeTo(250);
    const { rerender } = render(<Path />);
    const longer = (
      <Breadcrumb>
        <Link label="Home" />
        <BreadcrumbItem>Category</BreadcrumbItem>
        <Link label="Bbbb" />
        <Link label="Cccc" />
        <Page />
      </Breadcrumb>
    );
    rerender(longer);
    expect(list()).toEqual(['Home', '…', 'Cccc', 'Page']);
    await userEvent.click(more());
    expect(menu()).toEqual(['Bbbb']);
    expect(screen.getByRole('menu').textContent).toContain('Category');
  });

  // A path that goes through three items, which are never shortened, and is four items long again.
  const Crumb = ({ label }: { label: string }) => <Link label={label} />;
  const four = (
    <Breadcrumb>
      <Link label="Home" />
      <Link label="Aaaa" />
      <Link label="Bbbb" />
      <Page />
    </Breadcrumb>
  );
  const three = (
    <Breadcrumb>
      <Link label="Home" />
      <Link label="Aaaa" />
      <Page />
    </Breadcrumb>
  );
  const crumbs = (...labels: string[]) => (
    <Breadcrumb>
      {labels.map((label) => (
        <Crumb key={label} label={label} />
      ))}
    </Breadcrumb>
  );
  it.each([
    ['in a room that has grown', 180, 1000, ['Home', '…', 'Bbbb', 'Page'], ['Home', 'Aaaa', 'Bbbb', 'Page']],
    ['in a room that is now short', 1000, 180, ['Home', 'Aaaa', 'Bbbb', 'Page'], ['Home', '…', 'Bbbb', 'Page']],
  ])('is measured again after a while with three items, %s', (_, before, after, first, last) => {
    page.resizeTo(before);
    const { rerender } = render(four);
    expect(list()).toEqual(first);
    rerender(three);
    page.resizeTo(after);
    rerender(four);
    expect(list()).toEqual(last);
  });

  it('is measured again after a while with three items, when the items are a component of the consumer', () => {
    page.resizeTo(250);
    const { rerender } = render(crumbs('Home', 'Aaaa', 'Bbbb', 'Page'));
    expect(list()).toEqual(['Home', 'Aaaa', 'Bbbb', 'Page']);
    rerender(crumbs('Home', 'Aaaa', 'Page'));
    rerender(crumbs('Home', 'Aaaa aaaa', 'Bbbb bbbb', 'Page'));
    expect(list()).toEqual(['Home', '…', 'Bbbb bbbb', 'Page']);
  });

  it('a link without an href is an item that leads nowhere in the menu', async () => {
    page.resizeTo(10);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onClick = vi.fn();
    render(
      <Breadcrumb>
        <Link label="Home" />
        <BreadcrumbItem>
          <BreadcrumbLink onClick={onClick}>Aaaa</BreadcrumbLink>
        </BreadcrumbItem>
        <Link label="Bbbb" />
        <Page />
      </Breadcrumb>,
    );
    await userEvent.click(more());
    expect(screen.getByRole('menuitem', { name: 'Aaaa' })).not.toHaveAttribute('href');
    expect(screen.getByRole('menuitem', { name: 'Bbbb' })).toHaveAttribute('href', '#Bbbb');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Aaaa' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('a child that renders several items is left alone', () => {
    page.resizeTo(10);
    const Several = () => (
      <>
        <Link label="Xxxx" />
        <Link label="Yyyy" />
      </>
    );
    render(
      <Breadcrumb>
        <Link label="Home" />
        <Several />
        <Link label="Aaaa" />
        <Page />
      </Breadcrumb>,
    );
    expect(list()).toEqual(['Home', 'Xxxx', 'Yyyy', 'Aaaa', 'Page']);
  });

  it('a link of a router stays itself in the menu, and the menu closes even when it cancels the click', async () => {
    page.resizeTo(10);
    const follow = vi.fn();
    const onClick = vi.fn();
    const Router = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }>(function Router({ to, onClick: click, children, ...rest }, ref) {
      return (
        <a
          {...rest}
          ref={ref}
          href={`#${to}`}
          data-router=""
          onClick={(event) => {
            click?.(event);
            event.preventDefault();
            follow(to);
          }}
        >
          {children}
        </a>
      );
    });
    render(
      <Breadcrumb>
        <Link label="Home" />
        <BreadcrumbItem>
          <BreadcrumbLink asChild aria-describedby="d" onClick={onClick}>
            <Router to="/a">Aaaa</Router>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <Link label="Bbbb" />
        <Page />
      </Breadcrumb>,
    );
    const user = userEvent.setup();
    await user.click(more());
    const item = screen.getByRole('menuitem', { name: 'Aaaa' });
    expect(item.hasAttribute('data-router')).toBe(true);
    expect(item.getAttribute('href')).toBe('#/a');
    expect(item.getAttribute('aria-describedby')).toBe('d');
    await user.click(item);
    expect(follow).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => expect(more()).toHaveFocus());
  });

  it.each([false, true])('a link that cancels the click closes the menu too (asChild: %s)', async (asChild) => {
    page.resizeTo(10);
    const cancel = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <Breadcrumb>
        <Link label="Home" />
        <BreadcrumbItem>
          {asChild ? (
            <BreadcrumbLink asChild>
              <a href="#a" onClick={cancel}>
                Aaaa
              </a>
            </BreadcrumbLink>
          ) : (
            <BreadcrumbLink href="#a" onClick={cancel}>
              Aaaa
            </BreadcrumbLink>
          )}
        </BreadcrumbItem>
        <Link label="Bbbb" />
        <Page />
      </Breadcrumb>,
    );
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Aaaa' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('a focused item that stays in the menu keeps the focus while the line changes', async () => {
    page.resizeTo(170);
    render(<Path />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    const item = screen.getByRole('menuitem', { name: 'Bbbb' });
    expect(item).toHaveFocus();
    page.resizeTo(10);
    expect(list()).toEqual(['Home', '…', 'Page']);
    expect(screen.getByRole('menuitem', { name: 'Bbbb' })).toBe(item);
    expect(item).toHaveFocus();
  });

  it('a menu open when the path gets short does not open again when it gets long', async () => {
    page.resizeTo(10);
    const { rerender } = render(<Path />);
    await userEvent.click(more());
    expect(menu()).toHaveLength(3);
    rerender(<Path path={['Home']} />);
    expect(list()).toEqual(['Home', 'Page']);
    rerender(<Path />);
    expect(list()).toEqual(['Home', '…', 'Page']);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('on a phone, where the menu is a panel, the path gets room while it is open: the focus follows its link to the line', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    page.resizeTo(10);
    render(<Path />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Bbbb' })).toHaveFocus();
    page.resizeTo(1000);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('link', { name: 'Bbbb' })).toHaveFocus();
  });

  it('the focus given back after the menu is gone is not given again when the path is hidden and shown', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    page.resizeTo(10);
    const Hideable = ({ hidden }: { hidden: boolean }) => (
      <Activity mode={hidden ? 'hidden' : 'visible'}>
        <Path />
      </Activity>
    );
    const { rerender } = render(<Hideable hidden={false} />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    page.resizeTo(1000);
    const link = screen.getByRole('link', { name: 'Bbbb' });
    expect(link).toHaveFocus();
    act(() => link.blur());
    await act(async () => rerender(<Hideable hidden />));
    await act(async () => rerender(<Hideable hidden={false} />));
    expect(document.body).toHaveFocus();
  });

  // The page cuts the path to three items, which are never shortened, in answer to the change that empties the menu.
  // `Cccc` stays in the same place, so its node is still there when the path gets long again.
  it.each([['menu', true], ['panel', false]])('a path cut short while the focus was to be given back takes no focus when it gets long (%s)', async (_, wide) => {
    vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
    page.resizeTo(10);
    const Short = ({ step }: { step: number }) => {
      const [cut, setCut] = useState(false);
      useLayoutEffect(() => setCut(step === 1), [step]);
      const labels = cut ? ['Aaaa', 'Bbbb', 'Cccc'] : ['Aaaa', 'Bbbb', 'Cccc', 'Dddd', step === 0 ? 'Eeee' : 'Eeee!'];
      return (
        <Breadcrumb>
          {labels.map((label) => (
            <BreadcrumbItem key={label.slice(0, 4)}>
              <BreadcrumbLink href={`#${label}`}>{label}</BreadcrumbLink>
            </BreadcrumbItem>
          ))}
        </Breadcrumb>
      );
    };
    const settled = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 20))));
    const { rerender } = render(<Short step={0} />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Cccc' })).toHaveFocus();
    page.layout.room = 1000;
    rerender(<Short step={1} />);
    await settled();
    expect(list()).toHaveLength(3);
    act(() => (document.activeElement as HTMLElement).blur());
    rerender(<Short step={2} />);
    await settled();
    expect(list()).toHaveLength(5);
    expect(document.body).toHaveFocus();
  });

  it('the focus follows its link into the menu and back; a menu that went away does not come back open', async () => {
    render(<Path />);
    act(() => screen.getByRole('link', { name: 'Bbbb' }).focus());
    page.resizeTo(10);
    expect(more()).toHaveFocus();
    page.resizeTo(1000);
    expect(screen.getByRole('link', { name: 'Cccc' })).toHaveFocus();
    page.resizeTo(10);
    await userEvent.click(more());
    page.resizeTo(1000);
    expect(screen.queryByRole('menu')).toBeNull();
    page.resizeTo(10);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
