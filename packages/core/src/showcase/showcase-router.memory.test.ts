import { describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, parseRoute, type MemoryShowcaseRouter } from './showcase-router';

// #1112: one in-memory router per copy of the showcase on a Docs page. Checked against a MODEL written here, from the
// rules of the router (not from its code): a copy is a list of entries (its query parameters and whether the list
// pushed it) and a position; nothing a copy does changes another copy, the page URL or the page history.
vi.mock('./showcase-modules', () => ({ SHOWCASE_MODULES: ['alpha', 'beta'] }));
const MODULES = ['alpha', 'beta'] as const;

type Params = Record<string, string>;
interface Entry {
  params: Params;
  fromList: boolean;
}
interface CopyModel {
  entries: Entry[];
  index: number;
}

const routeOf = (params: Params) => {
  const named = params.module;
  if (named && !(MODULES as readonly string[]).includes(named)) return { module: 'alpha', kind: 'list' as const };
  const module = named || 'alpha'; // no module: the first one
  if (params.record) return { module, kind: 'record' as const, id: params.record };
  return params.create === '1' ? { module, kind: 'create' as const } : { module, kind: 'list' as const };
};
const withRoute = (params: Params, route: { module: string; kind: 'list' | 'record' | 'create'; id?: string }): Params => {
  const next: Params = { ...params, module: route.module };
  delete next.record;
  delete next.create;
  if (route.kind === 'record') next.record = route.id!;
  if (route.kind === 'create') next.create = '1';
  return next;
};
const sameParams = (a: Params, b: Params) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** The model of one copy: what each gesture does to its entries. */
const model = {
  current: (c: CopyModel) => c.entries[c.index]!,
  push(c: CopyModel, entry: Entry) {
    c.entries.splice(c.index + 1, c.entries.length, entry);
    c.index += 1;
  },
  open(c: CopyModel, route: Parameters<typeof withRoute>[1], fromList: boolean) {
    const params = withRoute(model.current(c).params, route);
    if (sameParams(params, model.current(c).params)) return; // a double click: no entry
    model.push(c, { params, fromList });
  },
  list(c: CopyModel, key: string, value: string | null, mode: 'replace' | 'push') {
    const params = { ...model.current(c).params };
    if (value === null) delete params[key];
    else params[key] = value;
    if (mode === 'push') model.push(c, { params, fromList: model.current(c).fromList });
    else c.entries[c.index] = { ...model.current(c), params };
  },
  leave(c: CopyModel) {
    if (model.current(c).fromList) {
      c.index -= 1;
      return;
    }
    const cur = model.current(c);
    c.entries[c.index] = { ...cur, params: withRoute(cur.params, { module: routeOf(cur.params).module, kind: 'list' }) };
  },
  go(c: CopyModel, delta: -1 | 1) {
    c.index = Math.max(0, Math.min(c.entries.length - 1, c.index + delta));
  },
};

const paramsOf = (search: string): Params => Object.fromEntries(new URLSearchParams(search));

/** A small seeded generator (mulberry32): the same seed gives the same sequence. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Distinct starting points: a list, a record (a Docs copy that starts on a page), another module, list parameters.
const INITIAL = ['', '?module=alpha&record=a-7', '?module=beta&beta.q=north', '?alpha.filter=open&alpha.sort=amount.desc'];

describe('createMemoryRouter: one router per copy, against a model (#1112)', () => {
  it('50+ random sequences of open, Back, Forward, filter, search and sort on three copies', () => {
    const pageUrl = window.location.href;
    const pageHistory = window.history.length;
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed);
      const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
      const copies = INITIAL.slice(0, 3).map((_, i) => {
        const initial = INITIAL[(seed + i) % INITIAL.length]!;
        const router = createMemoryRouter({ initial });
        const heard = { count: 0 };
        router.subscribe(() => (heard.count += 1));
        return { router, heard, model: { entries: [{ params: paramsOf(initial), fromList: false }], index: 0 } as CopyModel };
      });
      const log: string[] = [];
      for (let step = 0; step < 30; step++) {
        const copy = pick(copies);
        const at = copies.indexOf(copy);
        const before = copies.map((c) => ({ search: c.router.search(), heard: c.heard.count }));
        const { router, model: m } = copy;
        const route = parseRoute(router.search());
        const p = `${route.module}.`;
        const op = pick(['record', 'create', 'related', 'module', 'leave', 'back', 'forward', 'filter', 'search', 'sort', 'clear'] as const);
        const mode = pick(['replace', 'push'] as const);
        log.push(`copy ${at}: ${op}${['filter', 'search', 'sort', 'clear'].includes(op) ? ` (${mode})` : ''}`);
        switch (op) {
          case 'record': {
            const id = `${route.module[0]}-${1 + Math.floor(next() * 3)}`;
            router.open({ module: route.module, kind: 'record', id }, true);
            model.open(m, { module: route.module, kind: 'record', id }, true);
            break;
          }
          case 'create':
            router.open({ module: route.module, kind: 'create' }, true);
            model.open(m, { module: route.module, kind: 'create' }, true);
            break;
          case 'related': {
            const module = pick(MODULES);
            router.open({ module, kind: 'record', id: `${module[0]}-9` }, false);
            model.open(m, { module, kind: 'record', id: `${module[0]}-9` }, false);
            break;
          }
          case 'module': {
            const module = pick(MODULES);
            router.open({ module, kind: 'list' }, false);
            model.open(m, { module, kind: 'list' }, false);
            break;
          }
          case 'leave':
            router.leave();
            model.leave(m);
            break;
          case 'back':
          case 'forward': {
            const delta = op === 'back' ? -1 : 1;
            (router as MemoryShowcaseRouter).go(delta);
            model.go(m, delta);
            break;
          }
          default: {
            const [key, value] =
              op === 'filter' ? [`${p}filter`, pick(['open', 'closed'])] : op === 'search' ? [`${p}q`, pick(['north', 'kiwi 2'])] : op === 'sort' ? [`${p}sort`, pick(['amount.asc', 'date.desc'])] : [`${p}q`, null];
            const params = new URLSearchParams(router.search());
            if (value === null) params.delete(key);
            else params.set(key, value);
            router.listAdapter!.write(params, mode);
            model.list(m, key, value, mode);
          }
        }
        const where = `seed ${seed}, step ${step}:\n${log.join('\n')}`;
        // The copy is where the model says, entry by entry.
        expect(paramsOf(router.search()), where).toEqual(model.current(m).params);
        expect((router as MemoryShowcaseRouter).index, where).toBe(m.index);
        expect((router as MemoryShowcaseRouter).entries.map(paramsOf), where).toEqual(m.entries.map((e) => e.params));
        expect(parseRoute(router.search()), where).toEqual(routeOf(model.current(m).params));
        expect(router.isLeaving(), where).toBe(false);
        // The other copies did not change and heard nothing; the page URL and history did not move.
        copies.forEach((c, i) => {
          if (i === at) return;
          expect(c.router.search(), `${where}\n(copy ${i})`).toBe(before[i]!.search);
          expect(c.heard.count, `${where}\n(copy ${i} notified)`).toBe(before[i]!.heard);
        });
        expect(window.location.href, where).toBe(pageUrl);
        expect(window.history.length, where).toBe(pageHistory);
      }
    }
  });

  it('a copy that starts on a record: Back to list replaces the page with its list (no entry before it)', () => {
    const router = createMemoryRouter({ initial: '?module=beta&record=b-3&beta.q=north' });
    expect(parseRoute(router.search())).toEqual({ module: 'beta', kind: 'record', id: 'b-3' });
    router.leave();
    expect(paramsOf(router.search())).toEqual({ module: 'beta', 'beta.q': 'north' });
    expect(router.entries).toHaveLength(1);
  });

  it('a record opened from the list: leave goes back to the list entry, Forward reopens the record', () => {
    const router = createMemoryRouter({ initial: '?alpha.q=x' });
    router.open({ module: 'alpha', kind: 'record', id: 'a-1' }, true);
    router.open({ module: 'alpha', kind: 'record', id: 'a-1' }, true); // a double click
    expect(router.entries).toHaveLength(2);
    router.leave();
    expect(paramsOf(router.search())).toEqual({ 'alpha.q': 'x' });
    router.go(1);
    expect(parseRoute(router.search())).toEqual({ module: 'alpha', kind: 'record', id: 'a-1' });
  });

  it('replace drops the fromList marker: leave then lists the module in place', () => {
    const router = createMemoryRouter();
    router.open({ module: 'alpha', kind: 'record', id: 'a-1' }, true);
    router.replace('?module=alpha&record=a-2');
    router.leave();
    expect(router.entries).toHaveLength(2);
    expect(paramsOf(router.search())).toEqual({ module: 'alpha' });
  });

  it('the href of a route: from the current query, through hrefFor; an unknown module throws', () => {
    const router = createMemoryRouter({ initial: '?alpha.sort=amount.desc', hrefFor: (s) => `/story${s}` });
    expect(router.href({ module: 'alpha', kind: 'record', id: 'a-4' })).toBe('/story?alpha.sort=amount.desc&module=alpha&record=a-4');
    expect(createMemoryRouter().href({ module: 'alpha', kind: 'list' })).toBe('?module=alpha');
    expect(() => router.href({ module: 'gamma', kind: 'list' })).toThrow(/unknown module "gamma"/);
    expect(() => router.open({ module: 'gamma', kind: 'list' }, false)).toThrow(/unknown module "gamma"/);
    expect(router.entries).toHaveLength(1);
  });

  it('the scroll key follows the list parameters of its own prefix only', () => {
    const a = createMemoryRouter({ initial: '?alpha.q=x&beta.q=y&module=alpha' });
    expect(a.scrollKey('alpha')).toBe('alpha?alpha.q=x');
    a.listAdapter!.write(new URLSearchParams('alpha.q=x&beta.q=z&module=alpha'), 'replace');
    expect(a.scrollKey('alpha')).toBe('alpha?alpha.q=x');
    a.listAdapter!.write(new URLSearchParams('alpha.sort=amount.desc&alpha.q=y'), 'replace');
    expect(a.scrollKey('alpha')).toBe('alpha?alpha.q=y&alpha.sort=amount.desc');
  });

  it("each copy keeps its saved scroll in its own storage: forgetting one copy's leaves the others and sessionStorage", () => {
    window.sessionStorage.setItem('rop:list-report-scroll:alpha#/?', '{"top":5,"left":0}');
    const a = createMemoryRouter({ initial: '?alpha.q=x' });
    const b = createMemoryRouter({ initial: '?alpha.q=x' });
    expect(a.scrollStorage).not.toBe(b.scrollStorage);
    a.scrollStorage!.setItem('k', '{"top":1,"left":0}');
    b.scrollStorage!.setItem('k', '{"top":2,"left":0}');
    a.scrollStorage!.setItem('j', '{"top":3,"left":0}');
    expect(a.scrollStorage!.getItem('k')).toBe('{"top":1,"left":0}');
    a.scrollStorage!.removeItem('j');
    expect(a.scrollStorage!.getItem('j')).toBeNull();
    a.forgetScroll();
    expect(a.scrollStorage!.getItem('k')).toBeNull();
    expect(b.scrollStorage!.getItem('k')).toBe('{"top":2,"left":0}');
    expect(window.sessionStorage.getItem('rop:list-report-scroll:alpha#/?')).toBe('{"top":5,"left":0}');
    window.sessionStorage.clear();
  });
});
