// Story-only: the mini-router of the record-editing showcases (#150, shared since #363, with modules since
// #518). No new library API: ~100 lines on `history` + `popstate`.
//   - the route is ONE tagged value, `Route` = list | record(id) | create, of ONE module (a record type:
//     `/<module>`, `/<module>/<id>`, `/<module>/new`). In the URL it is carried by the `record=<id>` and
//     `create=1` query parameters, plus `module=<name>`: every module is written the same way (#527: no module is
//     special), and a URL with no `module` opens the FIRST registered one. They are only ever READ through
//     `parseRoute` (one value: with both `record` and `create` present `record` wins, documented; an unknown
//     module is the list of the first one) and only ever WRITTEN through `routeSearch`, which sets exactly
//     the ones of the route and removes the others. So "both present" can be parsed but never produced, and
//     leaving a page clears both. A route added later (Delete, #365/#366) is one more member of the union;
//     every other parameter (the list's own, the page's) is kept byte for byte by `updateSearch`;
//   - opening = `pushState` (so Back/Forward work) with a marker in `history.state`;
//   - leaving = `history.back()` when this entry was pushed by the list (exact restoration, and Forward
//     reopens the page), otherwise (deep link) a `replaceState` to the list URL of the same module;
//   - the list restores its scroll by itself (`useListReportScrollRestoration`, keyed on the list's own
//     parameters: no route parameter is one of them);
//   - since #519 the list parameters (pill, search, sort) and the saved scroll are per module, never shared:
//     every module has them under its own name (`tasks.q`, see `listParamPrefix`), so two modules in one
//     iframe each come back to their own list;
//   - since #519 the modules are ONE static list (`showcase-modules.ts`) read by the parsing AND by the writing:
//     opening a page of a module that is not there throws, it never writes a URL read back as another list.
//   - since #1112 the router is an OBJECT (`ShowcaseRouter`) the shell takes from `ShowcaseRouterContext`: by default
//     `windowRouter`, the functions below on the real page URL (a story, as before); on a Docs page every copy of the
//     showcase gets its own `createMemoryRouter` (an in-memory URL and history, see `showcaseDocsRouter` at the end), so
//     a copy never reacts to another and the page URL never changes.
import { createContext, createElement, useContext, useState, type ReactElement, type ReactNode } from 'react';
import { createMemoryUrlAdapter } from '../internal/memory-url-adapter';
import { updateSearch, type ListReportUrlAdapter } from '../list-report/use-list-report-url-state';
import { SHOWCASE_MODULES } from './showcase-modules';

export { SHOWCASE_MODULES };
/** The module a URL with no `module` opens: the first registered one. */
export const FIRST_MODULE: string = SHOWCASE_MODULES[0];

/** Whether `module` is one of the registered modules (`SHOWCASE_MODULES`). */
export const isShowcaseModule = (module: string): boolean => SHOWCASE_MODULES.includes(module);

/**
 * Throws for a module that is not registered: a URL written for it would be read back as the list of the first
 * module (`parseRoute`). A programming error of the showcase, so it fails loudly instead of navigating somewhere else.
 */
export function assertShowcaseModule(module: string): void {
  if (!isShowcaseModule(module)) {
    throw new Error(`[showcase] unknown module "${module}": add it to SHOWCASE_MODULES (showcase-modules.ts).`);
  }
}

/**
 * The `prefix` of a module's list parameters and saved scroll (`useListReportUrlState`,
 * `useListReportScrollRestoration`): the module name (`tasks.q`, `tasks.sort` and the pill), so no two modules share them.
 */
export const listParamPrefix = (module: string): string => module;

export type Route = { module: string } & ({ kind: 'list' } | { kind: 'record'; id: string } | { kind: 'create' });

/** One canonical string per route (unambiguous whatever the module name or the id contain). */
export const routeKey = (route: Route): string =>
  JSON.stringify([route.module, route.kind, route.kind === 'record' ? route.id : null]);

/**
 * The route of a query string. `modules`: the known ones, the first is what a URL with no `module` opens
 * (`SHOWCASE_MODULES`). A missing or empty `module` is the first one; an unknown one shows ITS list, whatever else the URL asks.
 */
export function parseRoute(search: string, modules: readonly [string, ...string[]] = SHOWCASE_MODULES): Route {
  const params = new URLSearchParams(search);
  const named = params.get('module');
  const fallback = modules[0];
  if (named && !modules.includes(named)) return { module: fallback, kind: 'list' };
  const module = named || fallback;
  const record = params.get('record');
  if (record) return { module, kind: 'record', id: record }; // `record` wins when both are present
  return params.get('create') === '1' ? { module, kind: 'create' } : { module, kind: 'list' };
}

/**
 * `search` with the route parameters set for `route`: exactly the ones it needs (the module always, as every module
 * is written the same way), every other parameter kept byte for byte.
 */
export function routeSearch(search: string, route: Route): string {
  return updateSearch(search, {
    module: route.module,
    record: route.kind === 'record' ? route.id : null,
    create: route.kind === 'create' ? '1' : null,
  });
}

const FROM_LIST = 'ropFromList';
let routeListeners: (() => void)[] = [];
const notifyRoute = () => routeListeners.forEach((l) => l());

export const subscribeRoute = (listener: () => void) => {
  routeListeners = [...routeListeners, listener];
  window.addEventListener('popstate', listener);
  return () => {
    routeListeners = routeListeners.filter((l) => l !== listener);
    window.removeEventListener('popstate', listener);
  };
};

export const readRoute = (): Route => parseRoute(window.location.search);
/**
 * Primitive snapshots for `useSyncExternalStore`, both derived from the ONE parsed route (never both set), for
 * one module (the caller binds it).
 */
export const readRecord = (module: string): string | null => {
  const route = readRoute();
  return route.module === module && route.kind === 'record' ? route.id : null;
};
export const readCreate = (module: string): boolean => {
  const route = readRoute();
  return route.module === module && route.kind === 'create';
};

const stateObject = (): Record<string, unknown> => {
  const s: unknown = window.history.state;
  return typeof s === 'object' && s !== null ? (s as Record<string, unknown>) : {};
};

/** The current URL with the route parameters set for `route`. */
const routeUrl = (route: Route): string =>
  `${window.location.pathname}${routeSearch(window.location.search, route)}${window.location.hash}`;

/**
 * The href of a record: the current list parameters plus `record=<id>` (and its `module`).
 * Throws for a module that is not registered (`assertShowcaseModule`).
 */
export const recordHref = (id: string, module: string): string => {
  assertShowcaseModule(module);
  return routeUrl({ module, kind: 'record', id });
};

/**
 * `fromList`: the entry is pushed by the list of the SAME module (a row, "New ..."), so leaving the page is
 * `history.back()` (exact restoration, Forward reopens the page). `false` (#525: another module's nav link, a link
 * from a record to a related record): the entry before is NOT this module's list, so leaving the page goes to the
 * list of its module (as a deep link does), never back to where the user came from.
 */
function open(route: Route, fromList: boolean): void {
  assertShowcaseModule(route.module); // before anything is written: no URL, no history entry, no report
  // A double click leaves ONE history entry. Compared as URLs, not as routes: a URL with no `module` already parses
  // as the first module's route, but it is not the URL this module is written with (#527).
  const url = routeUrl(route);
  if (url === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
  window.history.pushState({ ...stateObject(), [FROM_LIST]: fromList }, '', url);
  notifyRoute();
}

export const openRecord = (id: string, module: string): void => open({ module, kind: 'record', id }, true);
export const openCreate = (module: string): void => open({ module, kind: 'create' }, true);

/**
 * #525: the href of the list of `module` (what the app's navigation links to): the list parameters of every module
 * are kept as they are, so a module comes back with its own pill, search and sort. Throws for an unregistered module.
 */
export const moduleHref = (module: string): string => {
  assertShowcaseModule(module);
  return routeUrl({ module, kind: 'list' });
};

/** #525: shows the list of `module` (a `pushState`: Back returns to where the user was). */
export const openModule = (module: string): void => open({ module, kind: 'list' }, false);

/**
 * #525: opens a record of ANOTHER module from a page (the order's customer). A `pushState`, so browser Back returns to
 * the page it left; the page's own "Back to list" goes to the list of ITS module (the entry before is not that list).
 */
export const openRelated = (id: string, module: string): void => open({ module, kind: 'record', id }, false);

/**
 * #525: replaces the URL of the current entry with `url` (path and query) and tells the route's subscribers, with NO
 * `popstate`: it is not a traversal, so a dirty-guard (which reads every `popstate` as browser Back/Forward and undoes
 * it with `history.go`) never takes it for one. For a change the app makes by itself while it runs (a Storybook
 * control), which asks the page's guard BEFORE calling it. The `fromList` marker goes with the page it described.
 * Only the router's subscribers are told: a list that reads its own parameters must be mounted again to see them.
 */
export function replaceRoute(url: string): void {
  const state = { ...stateObject() };
  delete state[FROM_LIST];
  window.history.replaceState(state, '', url);
  notifyRoute();
}

// `history.back()` is asynchronous: until its `popstate` the page is still on screen and still carries the
// marker, so a second click would go back TWO entries (out of the app). One at a time.
let leaving = false;
export const isLeaving = (): boolean => leaving;

/** Leaves the current page for the list of its module, whichever page it is. */
export function leaveRoute(): void {
  if (stateObject()[FROM_LIST] === true) {
    if (leaving) return;
    leaving = true;
    window.addEventListener('popstate', () => (leaving = false), { once: true });
    window.history.back(); // `popstate` re-renders the list
    return;
  }
  // Deep link: there is no list entry before this one. The list URL carries no route parameter but its module.
  window.history.replaceState(stateObject(), '', routeUrl({ module: readRoute().module, kind: 'list' }));
  notifyRoute();
}

/* ------------------------------------------------------------------------------------------ */
/* #1112: the router as an object, one per copy of the showcase.                               */
/* ------------------------------------------------------------------------------------------ */

/** What the shell (`RecordApp`, `RecordCrud`, `RecordListView`) asks of a router. */
export interface ShowcaseRouter {
  /** The current query string (`''` or `?a=1&b=2`): the route and every list parameter. */
  search(): string;
  /** Called after every change of the query string. Stable identity (it goes to `useSyncExternalStore`). */
  subscribe(listener: () => void): () => void;
  /** The `href` of a route, from the CURRENT query string. Throws for a module that is not registered. */
  href(route: Route): string;
  /** Shows `route` with a new history entry (`fromList`: see `open` above). One entry for a double click. */
  open(route: Route, fromList: boolean): void;
  /** Replaces the current entry's query string (`replaceRoute`): not a traversal, the `fromList` marker goes. */
  replace(search: string): void;
  /** Leaves the current page for the list of its module (`leaveRoute`). */
  leave(): void;
  /** `true` while a `leave` that goes back is on its way (`history.back()` is asynchronous). */
  isLeaving(): boolean;
  /** For `useListReportUrlState`: where the list parameters live. `undefined`: the browser URL. */
  listAdapter: ListReportUrlAdapter | undefined;
  /** For `useListReportScrollRestoration`: the key of a list's saved scroll. `undefined`: its default (the page URL). */
  scrollKey(prefix: string): string | undefined;
  /** For `useListReportScrollRestoration`: where this router's lists keep their saved scroll. `undefined`: `sessionStorage`. */
  scrollStorage: ScrollStorage | undefined;
  /** Forgets the saved scroll of every list of THIS router (as at the start of a story): another copy keeps its own. */
  forgetScroll(): void;
}

/** What `useListReportScrollRestoration` reads and writes a saved scroll with (its `storage` option). */
export type ScrollStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The prefix of every saved list scroll (`useListReportScrollRestoration`). */
const SCROLL_KEY_PREFIX = 'rop:list-report-scroll:';

/** Forgets every saved list scroll of `storage` (the page's `sessionStorage` for a story); other keys stay. */
export function forgetSavedScroll(storage: Storage): void {
  for (const key of Object.keys(storage)) {
    if (key.startsWith(SCROLL_KEY_PREFIX)) storage.removeItem(key);
  }
}

/** The route the query string shows, for one module: its record id, or `null`. */
export const recordOf = (search: string, module: string): string | null => {
  const route = parseRoute(search);
  return route.module === module && route.kind === 'record' ? route.id : null;
};
/** Whether the query string shows the creation page of `module`. */
export const creatingOf = (search: string, module: string): boolean => {
  const route = parseRoute(search);
  return route.module === module && route.kind === 'create';
};

/** The router of a story: the real page URL and the browser history (the functions above). */
export const windowRouter: ShowcaseRouter = {
  search: () => window.location.search,
  subscribe: subscribeRoute,
  href: (route) => {
    assertShowcaseModule(route.module);
    return routeUrl(route);
  },
  open,
  replace: (search) => replaceRoute(`${window.location.pathname}${search}`),
  leave: leaveRoute,
  isLeaving,
  listAdapter: undefined,
  scrollKey: () => undefined,
  scrollStorage: undefined,
  forgetScroll: () => forgetSavedScroll(window.sessionStorage),
};

export interface MemoryShowcaseRouter extends ShowcaseRouter {
  /** The simulated Back and Forward of this copy (a traversal: no `fromList` marker changes). */
  go(delta: -1 | 1): void;
  /** The history entries (query strings without `?`) and the current index, for tests. */
  readonly entries: readonly string[];
  readonly index: number;
}

export interface MemoryShowcaseRouterOptions {
  /** The query string the copy starts on (a route and list parameters). Default `''`: the first module's list. */
  initial?: string;
  /** The `href` of a query string of this copy. Default: the query string itself (relative to the page). */
  hrefFor?: (search: string) => string;
}

/**
 * A router with its own URL and history in memory (`createMemoryUrlAdapter`), for one copy of the showcase on a page
 * that shows several: what it opens, leaves and filters never touches the page URL nor another copy. The same rules as
 * `windowRouter`, entry by entry: a list gesture keeps the entry's `fromList` marker (with `push`, the new entry
 * copies it, as `history.pushState(history.state)` does), `leave` goes back one entry only when the list pushed this
 * one, and a traversal is synchronous (nothing is "on its way"). The saved scroll of its lists lives in the router too
 * (`scrollStorage`, in memory): forgetting it (`forgetScroll`) never touches another copy's, nor `sessionStorage`.
 */
export function createMemoryRouter(options: MemoryShowcaseRouterOptions = {}): MemoryShowcaseRouter {
  const { initial = '', hrefFor = (search) => search } = options;
  // The `fromList` marker of every entry, aligned with the adapter's entries.
  const fromList: boolean[] = [false];
  let marker: boolean | undefined; // the marker of the entry `write` is about to store (`undefined`: keep / copy it)
  const memory = createMemoryUrlAdapter({
    initial: new URLSearchParams(initial).toString(),
    // Before the entry is stored and the listeners are told: they never see an entry without its marker.
    onWrite: (_search, mode) => {
      const at = memory.index;
      const next = marker ?? fromList[at] ?? false;
      if (mode === 'push') fromList.splice(at + 1, fromList.length, next);
      else fromList[at] = next;
      marker = undefined;
    },
  });
  const search = (): string => {
    const query = memory.read().toString();
    return query === '' ? '' : `?${query}`;
  };
  const write = (next: string, mode: 'replace' | 'push', entryMarker?: boolean): void => {
    marker = entryMarker;
    memory.write(new URLSearchParams(next), mode);
  };
  const saved = new Map<string, string>();
  const scrollStorage: ScrollStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => void saved.set(key, value),
    removeItem: (key) => void saved.delete(key),
  };
  const listOfCurrent = (): string => routeSearch(search(), { module: parseRoute(search()).module, kind: 'list' });
  return {
    get entries() {
      return memory.entries;
    },
    get index() {
      return memory.index;
    },
    search,
    subscribe: memory.subscribe,
    href: (route) => {
      assertShowcaseModule(route.module);
      return hrefFor(routeSearch(search(), route));
    },
    open: (route, list) => {
      assertShowcaseModule(route.module);
      const next = new URLSearchParams(routeSearch(search(), route)).toString();
      if (next === memory.read().toString()) return; // a double click: one entry
      write(next, 'push', list);
    },
    replace: (next) => write(next, 'replace', false),
    // `fromList`: the entry before is the list, go back to it. Otherwise (a deep link, another module's page) the
    // list of the module replaces the page, keeping the entry's marker (as `leaveRoute` keeps `history.state`).
    leave: () => (fromList[memory.index] ? memory.go(-1) : write(listOfCurrent(), 'replace')),
    isLeaving: () => false,
    listAdapter: memory,
    scrollKey: (prefix) => {
      const own = new URLSearchParams();
      const query = memory.read();
      for (const [key, value] of query) if (key.startsWith(`${prefix}.`)) own.append(key, value);
      own.sort();
      return `${prefix}?${own.toString()}`; // the storage is the copy's own: no copy id needed
    },
    scrollStorage,
    forgetScroll: () => saved.clear(),
    go: (delta) => memory.go(delta),
  };
}

/** The router of the showcase on screen: `windowRouter` unless a copy provides its own (`createMemoryRouter`). */
export const ShowcaseRouterContext = createContext<ShowcaseRouter>(windowRouter);
export const useShowcaseRouter = (): ShowcaseRouter => useContext(ShowcaseRouterContext);

/**
 * The URL a link of a Docs copy opens in a new tab (Ctrl+click, middle click): the copy's story on its own page, with
 * the copy's route and list parameters, so the new tab shows the same record and the same list.
 *
 * `embed=true`: Storybook does not run the story's `play` function on that page. Most showcase stories start their
 * `play` by resetting the route (`resetApp`, `resetSalesOrders`, ...), which would drop `record` and then play the
 * story's script in the new tab. In Storybook 10 `embed=true` only turns autoplay off and lets the page report its
 * size to an embedding parent, which a top-level tab does not have: the page looks the same (no bar, same decorators
 * and theme). One rule for every copy, Free or Pro, with or without a `play` function.
 */
export function storyUrl(storyId: string, search: string, pathname: string): string {
  const params = new URLSearchParams(search);
  params.set('id', storyId);
  params.set('viewMode', 'story');
  params.set('embed', 'true');
  return `${pathname}?${params.toString()}`;
}

/** Gives the showcase inside it its own in-memory router, created once for the life of the copy. */
export function ShowcaseCopyRouter({ storyId, initial, children }: { storyId: string; initial?: string; children?: ReactNode }) {
  const [router] = useState(() =>
    createMemoryRouter({ initial, hrefFor: (search) => storyUrl(storyId, search, window.location.pathname) }),
  );
  return createElement(ShowcaseRouterContext.Provider, { value: router }, children);
}

/**
 * The Storybook decorator of the showcase stories (#1112). A Docs page renders every story of a file in ONE document:
 * with the page URL as their router, about twenty copies of the app would all react to a link opened in one of them
 * (and re-render their lists on every gesture). In the Docs view each copy gets its own in-memory URL and history; in
 * the story view (one story per page) nothing changes: the real page URL, so direct links and Back/Forward work.
 */
export const showcaseDocsRouter = (Story: () => ReactNode, context: { id: string; viewMode: string }): ReactElement =>
  context.viewMode === 'docs' ? createElement(ShowcaseCopyRouter, { storyId: context.id }, createElement(Story)) : createElement(Story);
