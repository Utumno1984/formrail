import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ObjectPage } from './ObjectPage';
import { ObjectPageHeader, type ObjectPageHeaderProps } from './ObjectPageHeader';

// #1185, part 2b: the way back and "Scroll to top". Where they are is CSS: e2e/object-page-back-arrow.spec.ts.
const show = (props: Partial<ObjectPageHeaderProps>, headingLevel: 1 | 3 = 1) =>
  render(
    <ObjectPage headingLevel={headingLevel}>
      <ObjectPageHeader title="Order 1042" {...props} />
    </ObjectPage>,
  );
/** A click as the user makes it; whether the browser is left to act on it. */
const click = (target: HTMLElement, init: MouseEventInit = {}) => {
  const event = createEvent.click(target, init);
  fireEvent(target, event);
  return !event.defaultPrevented;
};

describe('ObjectPageHeader back', () => {
  it.each([undefined, ''])('is a button that submits no form without an address (%j): every click is the app\'s, once', (href) => {
    const onNavigate = vi.fn();
    show({ back: { label: 'Back to list', href, onNavigate } });
    const arrow = screen.getByRole('button', { name: 'Back to list' });
    expect(arrow).toHaveAttribute('type', 'button');
    expect(arrow).not.toHaveAttribute('href');
    click(arrow);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate.mock.calls[0]![0]).toMatchObject({ type: 'click' });
    click(arrow, { ctrlKey: true });
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it('is a link with an address: a plain click is the app\'s, once, and a modified one the browser\'s', () => {
    const onNavigate = vi.fn();
    show({ back: { label: 'Back to list', href: '/orders', onNavigate } });
    const arrow = screen.getByRole('link', { name: 'Back to list' });
    expect(arrow).toHaveAttribute('href', '/orders');
    expect(arrow).not.toHaveAttribute('type');
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) expect(click(arrow, init)).toBe(true);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(click(arrow)).toBe(false);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('comes before the title, whose name it does not change; a "Back" among the actions stays as it is', () => {
    show({ back: { label: 'Back to list' }, actions: <button>Back</button> });
    const heading = screen.getByRole('heading', { level: 1, name: 'Order 1042' });
    const arrow = screen.getByRole('button', { name: 'Back to list' });
    expect(arrow.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it('without a way back there is no arrow, and "Scroll to top" is not there until the stylesheet shows it', () => {
    show({});
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('ObjectPageHeader "Scroll to top"', () => {
  it.each([1, 3] as const)('gives the title of level %i the focus, then scrolls the page to the top at once', (level) => {
    const { container } = show({}, level);
    const scroller = container.querySelector<HTMLElement>('[data-object-page-scroller]')!;
    const focused: (Element | null)[] = [];
    scroller.scrollTo = vi.fn(() => void focused.push(document.activeElement)) as typeof scroller.scrollTo;
    click(screen.getByLabelText('Scroll to top'));
    expect(scroller.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' });
    expect(focused).toEqual([screen.getByRole('heading', { level })]);
  });

  it('takes its name from `labels`', () => {
    show({ labels: { scrollToTop: 'Torna su' } });
    expect(screen.getByLabelText('Torna su')).toHaveAttribute('type', 'button');
  });

  it.each([undefined, {}, { scrollToTop: undefined }, { scrollToTop: '' }])('has its default name with %j: never none', (labels) => {
    show({ labels });
    expect(screen.getByLabelText('Scroll to top')).toHaveAttribute('type', 'button');
  });
});
