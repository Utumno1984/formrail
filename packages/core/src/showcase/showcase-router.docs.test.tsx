import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { showcaseDocsRouter, storyUrl, useShowcaseRouter, windowRouter, type ShowcaseRouter } from './showcase-router';

// #1112: the decorator of the showcase stories. In the Docs view every copy gets its own in-memory router, whose links
// open the copy's story on its own page (Ctrl+click, middle click); in the story view nothing changes (the page URL).

describe('storyUrl', () => {
  it("is the story on its own page, with the copy's route and list parameters", () => {
    expect(storyUrl('showcase-app--manual', '?module=sales-orders&record=so-3&sales-orders.q=x', '/iframe.html')).toBe(
      '/iframe.html?module=sales-orders&record=so-3&sales-orders.q=x&id=showcase-app--manual&viewMode=story&embed=true',
    );
    // The page's own `id`/`viewMode` (a Docs page carries `viewMode=docs`) never win over the story's.
    expect(storyUrl('a--b', '?viewMode=docs&id=a--docs', '/iframe.html')).toBe('/iframe.html?viewMode=story&id=a--b&embed=true');
    // `embed=true` (the story's `play` function does not run in the new tab, #1112) is set once, whatever the page had.
    expect(storyUrl('a--b', '?embed=false&embed=x', '/iframe.html')).toBe('/iframe.html?embed=true&id=a--b&viewMode=story');
  });
});

describe('showcaseDocsRouter', () => {
  const seen: ShowcaseRouter[] = [];
  const Probe = () => {
    seen.push(useShowcaseRouter());
    return null;
  };

  it('in the Docs view each copy has its own router, kept across renders, with links to its story', () => {
    seen.length = 0;
    const tree = () => (
      <>
        {showcaseDocsRouter(Probe, { id: 'showcase-app--first', viewMode: 'docs' })}
        {showcaseDocsRouter(Probe, { id: 'showcase-app--second', viewMode: 'docs' })}
      </>
    );
    const view = render(tree());
    const [first, second] = seen;
    expect(first).not.toBe(windowRouter);
    expect(second).not.toBe(windowRouter);
    expect(first).not.toBe(second);
    view.rerender(tree());
    expect(seen.slice(-2)).toEqual([first, second]);
    const href = new URL(first!.href({ module: 'sales-orders', kind: 'record', id: 'so-3' }), 'http://localhost');
    expect(href.pathname).toBe(window.location.pathname);
    expect(Object.fromEntries(href.searchParams)).toEqual({
      module: 'sales-orders',
      record: 'so-3',
      id: 'showcase-app--first',
      viewMode: 'story',
      embed: 'true',
    });
    expect(new URL(second!.href({ module: 'customers', kind: 'list' }), 'http://localhost').searchParams.get('id')).toBe('showcase-app--second');
  });

  it('a link to a module that is not registered throws, on the page URL and in a copy', () => {
    expect(() => windowRouter.href({ module: 'gamma', kind: 'list' })).toThrow(/unknown module "gamma"/);
    seen.length = 0;
    render(<>{showcaseDocsRouter(Probe, { id: 'showcase-app--first', viewMode: 'docs' })}</>);
    expect(() => seen[0]!.href({ module: 'gamma', kind: 'list' })).toThrow(/unknown module "gamma"/);
  });

  it('in the story view the copy is on the page URL (windowRouter)', () => {
    seen.length = 0;
    render(<>{showcaseDocsRouter(Probe, { id: 'showcase-app--first', viewMode: 'story' })}</>);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r === windowRouter)).toBe(true);
  });
});
