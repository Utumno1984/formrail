import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// Random gesture sequences over the row actions of five rows (#1112, the menus, tooltips and hints mounted when a row is
// first used), checked after every step against a model of the page written from the contract of the row actions, not
// from their code:
// - at most one menu is open, the one of the row and form the model says, named after its row;
// - the focus is where the model puts it: Tab and Shift+Tab move to the next and previous tabbable control of the page
//   (closing an open menu first); Enter, Space or ArrowDown on a "…" opens its menu on its first available item; a click
//   on a "…" opens it with the focus on the menu; Escape and a chosen item give the focus back to the "…"; a removed
//   row gives it to the table; a change of form under an open menu gives it to the visible control of the row;
// - every action is called exactly as often as the model counts, an unavailable one never;
// - every control keeps its DOM node, also when the machinery of its row mounts;
// - a press and its release on two different rows (on text or on a control, the first gesture of a row or not) leave
//   no menu open that the model does not open, and the next gesture works.
// Fixed seeds; a failure names the seed, the steps that led to it and the whole history of the focus and of the presses
// (attached to the test too, beside the trace of the failure). `ROW_ACTIONS_SEED=<seed>` replays one sequence alone.

const STORY = 'internal-rowactionsgesturefixture--random';
const SEQUENCES = 50;
const STEPS = 30;
const TESTS = 10; // the sequences are spread over several tests, so the shards of the e2e job run them in parallel

const ORDERS = [
  { id: 'o1', code: 'ORD-101' },
  { id: 'o2', code: 'ORD-102' },
  { id: 'o3', code: 'ORD-103' },
  { id: 'o4', code: 'ORD-104' },
  { id: 'o5', code: 'ORD-105' },
] as const;
type Variant = 'a' | 'b';
type Form = 'wide' | 'narrow';
type ActionId = 'edit' | 'remove' | 'duplicate';

interface Action {
  id: ActionId;
  label: string;
  available: boolean;
}

/** The actions of a row, in order, as the fixture defines them (the contract the model holds the page to). */
function actionsOf(variant: Variant, rowId: string): Action[] {
  return variant === 'a'
    ? [
        { id: 'edit', label: 'Edit', available: true },
        { id: 'remove', label: 'Remove', available: rowId !== 'o3' },
        { id: 'duplicate', label: 'Duplicate', available: true },
      ]
    : [
        { id: 'edit', label: 'Rename', available: false },
        { id: 'remove', label: 'Remove', available: true },
        { id: 'duplicate', label: 'Duplicate', available: false },
      ];
}
/** The inline buttons (the actions with an icon) and the menu of a form. */
const inlineOf = (variant: Variant, rowId: string): Action[] => actionsOf(variant, rowId).filter((a) => a.id !== 'duplicate');
const menuOf = (variant: Variant, rowId: string, form: Form): Action[] =>
  form === 'wide' ? actionsOf(variant, rowId).filter((a) => a.id === 'duplicate') : actionsOf(variant, rowId);

// Where the focus is, as a name the page and the model share: `start`, `end`, `table`, `menu` (the panel), `body`,
// `inline:<row>:<action>`, `trigger:<row>:<form>`, `item:<action>`.
type Focus = string;

interface Model {
  variant: Variant;
  wide: boolean;
  rows: string[];
  menu: { row: string; form: Form } | null;
  /** In an open menu, the index of the highlighted item. */
  item: number;
  focus: Focus;
  /** Where else the focus may be after the last step, when the contract leaves a race open (see `clickInline`). */
  focusOr: Focus[];
  calls: Record<string, number>;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The page side: names the focused element, lists the tabbable controls in order, reads the menus and the nodes. */
function installProbe(page: Page) {
  return page.evaluate((orders) => {
    const codeToId = Object.fromEntries(orders.map((o) => [o.code, o.id]));
    const labelToAction: Record<string, string> = { Edit: 'edit', Rename: 'edit', Remove: 'remove', Duplicate: 'duplicate' };
    const rowIdOf = (el: Element) => {
      const tr = el.closest('tr');
      const code = tr?.querySelector('td')?.textContent ?? '';
      return codeToId[code] ?? '?';
    };
    const name = (el: Element | null): string => {
      if (!el || el === document.body) return 'body';
      const layer = el.closest('[role="tooltip"], [data-radix-popper-content-wrapper]:not(:has([role="menu"]))');
      if (layer) return `tooltip:${(layer.textContent ?? '').trim()}`;
      if (el.matches('[role="menu"]')) return 'menu';
      if (el.matches('[role="menuitem"]')) {
        const label = Object.keys(labelToAction).find((l) => (el.textContent ?? '').startsWith(l));
        return `item:${label ? labelToAction[label] : '?'}`;
      }
      if (el.tagName === 'BUTTON' && el.textContent === 'Start') return 'start';
      if (el.tagName === 'BUTTON' && el.textContent === 'End') return 'end';
      if (el.querySelector(':scope > table')) return 'table';
      const form = el.closest('[data-rop-row-actions-form]')?.getAttribute('data-rop-row-actions-form');
      const label = el.getAttribute('aria-label') ?? '';
      if (label.startsWith('Actions for ')) return `trigger:${rowIdOf(el)}:${form}`;
      if (form === 'wide') return `inline:${rowIdOf(el)}:${labelToAction[label.split(' ')[0] ?? ''] ?? '?'}`;
      // Another control (the column headers' sort buttons): named by its text, so that two of them never share a name.
      return `other:${el.tagName}:${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim()}`;
    };
    const tabbables = () =>
      [...document.querySelectorAll<HTMLElement>('button, [tabindex], a[href], input')].filter(
        (el) => el.tabIndex >= 0 && !el.closest('[role="menu"]') && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0,
      );
    const controls = (rowId: string) => {
      const tr = [...document.querySelectorAll('tbody tr')].find((r) => rowIdOf(r.querySelector('td') ?? r) === rowId);
      return tr ? [...tr.querySelectorAll('td:last-child button')] : [];
    };
    const w = window as unknown as {
      __probe: unknown;
      __nodes: Record<string, Element[]>;
    };
    w.__nodes = Object.fromEntries(orders.map((o) => [o.id, controls(o.id)]));
    w.__probe = { name, tabbables, controls, rowIdOf };
    // Where the focus went and where each press landed, in order, for the failure message.
    const focusLog: string[] = [];
    (window as unknown as { __focusLog: string[] }).__focusLog = focusLog;
    document.addEventListener('focusin', (event) => focusLog.push(name(event.target as Element)), true);
    document.addEventListener('focusout', (event) => {
      if (!(event as FocusEvent).relatedTarget) focusLog.push(`(${name(event.target as Element)} lost the focus to nothing)`);
    }, true);
    window.addEventListener('pointerdown', (event) => focusLog.push(`[press on ${name(event.target as Element)}]`), true);
    // The labels and hints open when each Escape goes down, read before any layer hears the key (the first capture
    // listener of `window`, the earliest target of the key). A label started by a hover opens after the provider's
    // delay, whenever that ends: read before the key, it can open in between and take the Escape for itself.
    const tooltipsAtEscape: number[] = [];
    (window as unknown as { __tooltipsAtEscape: number[] }).__tooltipsAtEscape = tooltipsAtEscape;
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') tooltipsAtEscape.push(document.querySelectorAll('[role="tooltip"]').length);
      },
      true,
    );
  }, ORDERS as unknown as { id: string; code: string }[]);
}

interface PageState {
  focus: Focus;
  menus: string[];
  tooltips: number;
  calls: Record<string, number>;
  rows: string[];
  nodes: string[];
}

type Probe = {
  name: (el: Element | null) => string;
  tabbables: () => HTMLElement[];
  controls: (rowId: string) => Element[];
  rowIdOf: (el: Element) => string;
};

const readState = (page: Page): Promise<PageState> =>
  page.evaluate(() => {
    const w = window as unknown as {
      __probe: Probe;
      __nodes: Record<string, Element[]>;
      __rowActionsFixture: { calls: Record<string, number> };
    };
    const rows = [...document.querySelectorAll('tbody tr')]
      .map((tr) => w.__probe.rowIdOf(tr.querySelector('td') ?? tr))
      .filter((id) => id !== '?');
    const nodes: string[] = [];
    for (const id of rows) {
      const now = w.__probe.controls(id);
      const then = w.__nodes[id] ?? [];
      if (now.length !== then.length || now.some((el, i) => el !== then[i])) nodes.push(`the controls of ${id} are not the nodes they were at mount`);
    }
    return {
      focus: w.__probe.name(document.activeElement),
      menus: [...document.querySelectorAll('[role="menu"]')].map((m) => {
        const trigger = document.getElementById(m.getAttribute('aria-labelledby') ?? '');
        return trigger ? w.__probe.name(trigger) : `unnamed menu`;
      }),
      tooltips: document.querySelectorAll('[role="tooltip"]').length,
      calls: { ...w.__rowActionsFixture.calls },
      rows,
      nodes,
    };
  });

/** The tabbable control after (or before) the one named `from`, by the browser's order of the page as it is now. */
const adjacent = (page: Page, from: Focus, back: boolean): Promise<Focus | null> =>
  page.evaluate(
    ([name, shift]) => {
      const w = window as unknown as { __probe: Probe };
      const list = w.__probe.tabbables();
      const at = list.findIndex((el) => w.__probe.name(el) === name);
      if (at < 0) return null;
      const next = list[at + (shift ? -1 : 1)];
      return next ? w.__probe.name(next) : null;
    },
    [from, back] as const,
  );

function expectedViolations(m: Model, s: PageState): string[] {
  const found: string[] = [];
  if (s.menus.length > 1) found.push(`${s.menus.length} menus open`);
  const expectedMenus = m.menu ? [`trigger:${m.menu.row}:${m.menu.form}`] : [];
  if (JSON.stringify(s.menus) !== JSON.stringify(expectedMenus)) found.push(`menus ${JSON.stringify(s.menus)}, the model says ${JSON.stringify(expectedMenus)}`);
  if (s.focus !== m.focus && !m.focusOr.includes(s.focus)) {
    found.push(`the focus is on ${s.focus}, the model says ${[m.focus, ...m.focusOr].join(' or ')}`);
  }
  if (s.tooltips > 1) found.push(`${s.tooltips} tooltips`);
  const keys = new Set([...Object.keys(s.calls), ...Object.keys(m.calls)]);
  for (const key of keys) if ((s.calls[key] ?? 0) !== (m.calls[key] ?? 0)) found.push(`${key} called ${s.calls[key] ?? 0} times, the model says ${m.calls[key] ?? 0}`);
  if (JSON.stringify(s.rows) !== JSON.stringify(m.rows)) found.push(`rows ${s.rows.join(',')}, the model says ${m.rows.join(',')}`);
  found.push(...s.nodes);
  return found;
}

async function runSequence(page: Page, seed: number) {
  const random = mulberry32(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  await gotoStory(page, STORY);
  await page.mouse.move(5, 5);
  await installProbe(page);
  await page.getByRole('button', { name: 'Start' }).focus();
  const m: Model = { variant: 'a', wide: true, rows: ORDERS.map((o) => o.id), menu: null, item: 0, focus: 'start', focusOr: [], calls: {} };
  const log: string[] = [];
  const form = (): Form => (m.wide ? 'wide' : 'narrow');
  const call = (row: string, action: ActionId) => {
    m.calls[`${row}:${action}`] = (m.calls[`${row}:${action}`] ?? 0) + 1;
  };
  /** An available action chosen on a row: called; "Remove" takes the row away, and the focus goes to the table. */
  const choose = (row: string, action: Action, focusAfter: Focus) => {
    call(row, action.id);
    if (action.id === 'remove') {
      m.rows = m.rows.filter((r) => r !== row);
      m.focus = 'table';
    } else m.focus = focusAfter;
  };
  const openMenu = (row: string, f: Form, by: 'key' | 'pointer') => {
    m.menu = { row, form: f };
    const items = menuOf(m.variant, row, f);
    // The first available item, or the first item when none is.
    const first = Math.max(0, items.findIndex((a) => a.available));
    m.item = first;
    m.focus = by === 'key' ? `item:${items[first]!.id}` : 'menu';
  };
  const triggerName = (row: string, f: Form) => `trigger:${row}:${f}`;
  const rowOfFocus = (): string | null => {
    const parts = m.focus.split(':');
    return parts[0] === 'inline' || parts[0] === 'trigger' ? parts[1]! : null;
  };
  /** The controls of a row in the form shown: the inline buttons and the "…" (wide), or the "…" alone (narrow). */
  const shownControls = (row: string): Focus[] =>
    m.wide
      ? [...inlineOf(m.variant, row).map((a) => `inline:${row}:${a.id}`), triggerName(row, 'wide')]
      : [triggerName(row, 'narrow')];
  /**
   * The centre of a target, only when the pointer there would reach it: a control by its name, a row's text cell
   * (`text:<row>`), its actions cell (`actions:<row>`) or an item of the open menu (`menuitem:<label>`). `null` when it
   * is not shown, or when something else is on top of it there (an open menu, a label, a hint): the step is then
   * skipped, as a user would not aim at what they cannot see.
   *
   * Read on a still layout: a floating layer follows its anchor a frame or more after the anchor moved (a row removed
   * above it, a re-render, a resize), and a layer that opens animates its box. The target and every floating layer are
   * measured once per frame until three frames in a row agree, so a menu still on its way to its trigger's new place is
   * never taken for where it ends (seed 1112326: the "…" of the row that moved up read free, the click landed on the
   * item of the menu that followed it a frame later).
   */
  const pointOf = (target: string) =>
    page.evaluate(async (t) => {
      const w = window as unknown as { __probe: Probe };
      const find = (): Element | null => {
        const [kind, rest] = t.split(':');
        if (kind === 'menuitem') {
          return [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((e) => (e.textContent ?? '').startsWith(rest!)) ?? null;
        }
        const row = [...document.querySelectorAll('tbody tr')].find((r) => w.__probe.rowIdOf(r.querySelector('td') ?? r) === rest);
        return kind === 'text'
          ? (row?.querySelector('td') ?? null)
          : kind === 'actions'
            ? (row?.querySelector('td:last-child') ?? null)
            : (w.__probe.tabbables().find((e) => w.__probe.name(e) === t) ?? null);
      };
      const layers = '[role="menu"], [role="tooltip"], [data-radix-popper-content-wrapper]';
      const snapshot = () => {
        const el = find();
        const boxes = [el, ...document.querySelectorAll(layers)].map((e) => {
          if (!e) return 'none';
          const r = e.getBoundingClientRect();
          return `${r.x},${r.y},${r.width},${r.height}`;
        });
        return boxes.join(';');
      };
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      // Still = three frames that agree (an observer of the anchor reports its move in the frame after it, and the
      // layer's new place is drawn in the next). A bound on the frames, not on the time: a layout that still moves after
      // 120 frames is measured as it is, and the hit test below decides.
      let last = snapshot();
      for (let n = 0, still = 0; n < 120 && still < 2; n++) {
        await frame();
        const now = snapshot();
        still = now === last ? still + 1 : 0;
        last = now;
      }
      const el = find();
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      const hit = document.elementFromPoint(at.x, at.y);
      return hit && el.contains(hit) ? at : null;
    }, target);
  /** Moves the pointer onto a target in one move (no path across an open menu, whose items take the focus on hover). */
  const moveTo = async (at: { x: number; y: number }) => page.mouse.move(at.x, at.y);
  /**
   * Moves the pointer onto a target and gives the point to press it, or `null` when it is not reachable. Read twice:
   * before the move, and again once the pointer is there. Leaving the previous place cancels the delay of a label
   * that place would open, but a label that opened before the move and sits over the target stays open under the
   * pointer (labels and hints are hoverable): the second read sees it, and the press is not made.
   */
  const aim = async (target: string) => {
    const at = await pointOf(target);
    if (!at) return null;
    await moveTo(at);
    const still = await pointOf(target);
    return still && still.x === at.x && still.y === at.y ? at : null;
  };

  for (let step = 0; step < STEPS; step++) {
    const kind = pick([
      'hover',
      'hoverActions',
      'leave',
      'tab',
      'tab',
      'tab',
      'shiftTab',
      'enter',
      'enter',
      'space',
      'arrowDown',
      'escape',
      'clickTrigger',
      'clickTrigger',
      'clickInline',
      'chooseClick',
      'pressElsewhere',
      'pressElsewhere',
      'pressControlElsewhere',
      'pressControlElsewhere',
      'resize',
      'removeRow',
      'variant',
    ] as const);
    const row = pick(m.rows);
    switch (kind) {
      case 'hover': {
        const at = await pointOf(`text:${row}`);
        log.push(`hover ${row}${at ? '' : ' (covered: skipped)'}`);
        if (at) await moveTo(at);
        break;
      }
      case 'hoverActions':
        // The pointer entering the actions cell (it mounts the row's machinery the first time): nothing opens but a
        // label, nothing moves.
        {
          const at = await pointOf(`actions:${row}`);
          log.push(`hover the actions of ${row}${at ? '' : ' (covered: skipped)'}`);
          if (at) await moveTo(at);
        }
        break;
      case 'leave':
        log.push('leave');
        await page.mouse.move(5, 5);
        break;
      case 'tab':
      case 'shiftTab': {
        const back = kind === 'shiftTab';
        // With a menu open, Tab closes it and moves on from its trigger.
        const from = m.menu ? triggerName(m.menu.row, m.menu.form) : m.focus;
        const next = await adjacent(page, from, back);
        if (!next) {
          log.push(`${kind} (at the edge or from ${from}: skipped)`);
          break;
        }
        log.push(`${kind} from ${from} to ${next}`);
        await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
        m.menu = null;
        m.focus = next;
        break;
      }
      case 'enter':
      case 'space':
      case 'arrowDown': {
        const key = kind === 'enter' ? 'Enter' : kind === 'space' ? ' ' : 'ArrowDown';
        const [what, focusRow, rest] = m.focus.split(':');
        if (what === 'trigger' && !m.menu) {
          log.push(`${kind} on ${m.focus}`);
          await page.keyboard.press(key === ' ' ? 'Space' : key);
          openMenu(focusRow!, rest as Form, 'key');
        } else if (what === 'item' && m.menu) {
          const items = menuOf(m.variant, m.menu.row, m.menu.form);
          if (kind === 'arrowDown') {
            log.push(`arrowDown in the menu of ${m.menu.row}`);
            await page.keyboard.press('ArrowDown');
            m.item = (m.item + 1) % items.length;
            m.focus = `item:${items[m.item]!.id}`;
          } else {
            const action = items[m.item]!;
            log.push(`${kind} on the item ${action.label} of ${m.menu.row}`);
            await page.keyboard.press(key === ' ' ? 'Space' : key);
            if (action.available) {
              const { row: r, form: f } = m.menu;
              m.menu = null;
              choose(r, action, triggerName(r, f));
            }
          }
        } else if (what === 'inline' && kind !== 'arrowDown') {
          const action = inlineOf(m.variant, focusRow!).find((a) => a.id === rest)!;
          log.push(`${kind} on ${m.focus}`);
          await page.keyboard.press(key === ' ' ? 'Space' : key);
          if (action.available) choose(focusRow!, action, m.focus);
        } else {
          log.push(`${kind} on ${m.focus} (nothing to do: skipped)`);
        }
        break;
      }
      case 'escape': {
        // One Escape per layer: a label or a hint open on top (a hover after the menu opened) closes first, alone. Which
        // one is on top is read when the key goes down, not before: a label whose hover delay is still running (the
        // pointer left on an inline action) may open between a read and the key.
        const escapes = () => page.evaluate(() => (window as unknown as { __tooltipsAtEscape: number[] }).__tooltipsAtEscape.length);
        const before = await escapes();
        await page.keyboard.press('Escape');
        const tooltipOpen = await page.evaluate((at) => (window as unknown as { __tooltipsAtEscape: number[] }).__tooltipsAtEscape[at], before);
        if (tooltipOpen === undefined) throw new Error(`seed ${seed}, step ${step + 1}: the page never heard the Escape`);
        log.push(tooltipOpen > 0 ? 'escape (closes the open label first)' : 'escape');
        if (tooltipOpen > 0) break;
        if (m.menu) {
          m.focus = triggerName(m.menu.row, m.menu.form);
          m.menu = null;
        }
        break;
      }
      case 'clickTrigger': {
        const name = triggerName(row, form());
        const at = await aim(name);
        if (!at) {
          log.push(`click ${name} (not shown or covered: skipped)`);
          break;
        }
        log.push(`click ${name}`);
        await page.mouse.click(at.x, at.y);
        if (m.menu && m.menu.row === row && m.menu.form === form()) {
          // Its own menu open: the press closes it, the trigger keeps the focus.
          m.menu = null;
          m.focus = name;
        } else openMenu(row, form(), 'pointer');
        break;
      }
      case 'clickInline': {
        if (!m.wide) {
          log.push('click an inline action (narrow form: skipped)');
          break;
        }
        const action = pick(inlineOf(m.variant, row));
        const name = `inline:${row}:${action.id}`;
        const at = await aim(name);
        if (!at) {
          log.push(`click ${name} (not shown or covered: skipped)`);
          break;
        }
        log.push(`click ${name}${action.available ? '' : ' (unavailable)'}`);
        await page.mouse.click(at.x, at.y);
        const menuOpen = m.menu;
        // A press outside an open menu closes it and reaches its target.
        m.menu = null;
        m.focus = name;
        if (action.available) choose(row, action, name);
        // "Remove" with another row's menu open: the press closes the menu, whose return of the focus (a frame later)
        // and the removal of the focused row race. The focus ends in the table or on that menu's "…", both in the table
        // (the menu's rule: a focus lost to `body` goes back to its trigger).
        if (action.available && action.id === 'remove' && menuOpen && menuOpen.row !== row) {
          m.focusOr = [triggerName(menuOpen.row, menuOpen.form)];
        }
        break;
      }
      case 'chooseClick': {
        if (!m.menu) {
          log.push('click an item (no menu open: skipped)');
          break;
        }
        const items = menuOf(m.variant, m.menu.row, m.menu.form);
        const action = pick(items);
        // By its position: Playwright's `click()` waits for an enabled element, and an unavailable item is `aria-disabled`.
        // One move and the press (no second read: the pointer on an item highlights it, which moves the focus).
        const at = await pointOf(`menuitem:${action.label}`);
        if (!at) {
          log.push(`click the item ${action.label} of ${m.menu.row} (covered: skipped)`);
          break;
        }
        log.push(`click the item ${action.label} of ${m.menu.row}${action.available ? '' : ' (unavailable)'}`);
        await page.mouse.click(at.x, at.y);
        if (action.available) {
          const { row: r, form: f } = m.menu;
          m.menu = null;
          choose(r, action, triggerName(r, f));
        } else {
          // Unavailable: the menu stays open; the pointer highlights it, which moves the focus onto it.
          m.item = items.indexOf(action);
          m.focus = `item:${action.id}`;
        }
        break;
      }
      case 'pressElsewhere': {
        // A press on a row's text and its release on another row: on its text or on one of its controls (no click: the
        // press was not on it).
        const other = pick(m.rows.filter((r) => r !== row));
        const release = other ? (random() < 0.5 ? pick(shownControls(other)) : `text:${other}`) : null;
        const to = release ? await pointOf(release) : null;
        const from = to ? await aim(`text:${row}`) : null;
        if (!from || !to) {
          log.push(`press on ${row}, release on ${release ?? 'another row'} (one row, or covered: skipped)`);
          break;
        }
        log.push(`press on ${row}, release on ${release}`);
        await page.mouse.down();
        // Read again once the press has acted (the menu it closed may have covered the release's target).
        await moveTo((await pointOf(release!)) ?? to);
        await page.mouse.up();
        // A drag across rows selects their text; a later press on a control inside that selection would start a drag
        // of it and leave the focus where it is (the browser's rule, not the row actions'). The user clicks it away.
        await page.evaluate(() => getSelection()?.removeAllRanges());
        // A press outside an open menu closes it; on text, the focus leaves the control it was on (the table's cells
        // are not focusable: it goes to the table's scroll container, which contains them).
        m.menu = null;
        m.focus = 'table';
        break;
      }
      case 'pressControlElsewhere': {
        // A press on a control of a row (the first gesture of that row, when untouched) and its release on another
        // row's text: the press acts as at a click (a "…" opens or closes its menu, an inline button takes the focus),
        // the release runs nothing.
        const other = pick(m.rows.filter((r) => r !== row));
        const name = pick(shownControls(row));
        const from = other ? await aim(name) : null;
        if (!other || !from) {
          log.push(`press ${name}, release elsewhere (one row, not shown or covered: skipped)`);
          break;
        }
        log.push(`press ${name}, release on ${other}`);
        await page.mouse.down();
        // Where the release goes is read once the press has acted (a menu it opened may cover a row).
        const to = (await pointOf(`text:${other}`)) ?? { x: 5, y: 5 };
        await moveTo(to);
        await page.mouse.up();
        // A drag across rows selects their text; a later press on a control inside that selection would start a drag
        // of it and leave the focus where it is (the browser's rule, not the row actions'). The user clicks it away.
        await page.evaluate(() => getSelection()?.removeAllRanges());
        if (name.startsWith('trigger:')) {
          if (m.menu && m.menu.row === row && m.menu.form === form()) {
            m.menu = null;
            m.focus = name;
          } else openMenu(row, form(), 'pointer');
        } else {
          m.menu = null;
          m.focus = name;
        }
        break;
      }
      case 'resize': {
        const [what, focusRow, f] = m.focus.split(':');
        const hidden = form();
        // A focused control of the form being hidden, with no menu open: only the inline buttons hand the focus over.
        if (!m.menu && what === 'trigger' && f === hidden) {
          log.push(`resize (focus on a closed trigger of the ${hidden} form: skipped)`);
          break;
        }
        log.push(`resize to ${m.wide ? 'narrow' : 'wide'}`);
        // The step ends when the re-render is on the page (two frames), not when the state is queued.
        await page.evaluate(async (wide) => {
          (window as unknown as { __rowActionsFixture: { setWide: (w: boolean) => void } }).__rowActionsFixture.setWide(wide);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, !m.wide);
        m.wide = !m.wide;
        if (m.menu && m.menu.form === hidden) {
          // The menu of the hidden form closes; the focus goes to the first control of the form shown in that row.
          const r = m.menu.row;
          m.menu = null;
          m.focus = m.wide ? `inline:${r}:edit` : triggerName(r, 'narrow');
        } else if (what === 'inline' && hidden === 'wide') {
          m.focus = triggerName(focusRow!, 'narrow');
        }
        break;
      }
      case 'removeRow': {
        if (m.rows.length <= 2) {
          log.push('remove a row (two left: skipped)');
          break;
        }
        log.push(`remove ${row} from outside`);
        await page.evaluate(async (id) => {
          (window as unknown as { __rowActionsFixture: { removeRow: (id: string) => void } }).__rowActionsFixture.removeRow(id);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, row);
        m.rows = m.rows.filter((r) => r !== row);
        const inMenu = m.menu?.row === row;
        if (inMenu) m.menu = null;
        if (rowOfFocus() === row || (inMenu && (m.focus === 'menu' || m.focus.startsWith('item:')))) m.focus = 'table';
        break;
      }
      case 'variant': {
        const next: Variant = m.variant === 'a' ? 'b' : 'a';
        log.push(`re-render with the actions of variant ${next}`);
        await page.evaluate(async (v) => {
          (window as unknown as { __rowActionsFixture: { setVariant: (v: string) => void } }).__rowActionsFixture.setVariant(v);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, next);
        m.variant = next;
        break;
      }
    }
    try {
      await expect.poll(async () => expectedViolations(m, await readState(page)), { timeout: 3000 }).toEqual([]);
      if (m.focusOr.length > 0) {
        // The race is settled: the model goes on from where the focus is.
        m.focus = (await readState(page)).focus;
        m.focusOr = [];
      }
    } catch (error) {
      // The whole history of the focus and of the presses, also attached to the test with the steps (the trace of the
      // failure is kept beside it, `trace: 'retain-on-failure'`).
      const focusLog = await page.evaluate(() => (window as unknown as { __focusLog: string[] }).__focusLog);
      const story =
        `seed ${seed}, step ${step + 1} (${log[log.length - 1]}): ${(error as Error).message}\nsteps:\n${log.map((s, n) => `${n + 1}. ${s}`).join('\n')}` +
        `\nfocus moves and presses: ${focusLog.join(' -> ')}`;
      await test.info().attach(`seed ${seed}`, { body: story, contentType: 'text/plain' });
      throw new Error(story);
    }
  }
}

test.describe('List Report row actions: random gesture sequences', () => {
  const perTest = SEQUENCES / TESTS;
  // `ROW_ACTIONS_SEED=<seed>` replays one sequence alone (the seed of a failure message).
  const only = Number(process.env.ROW_ACTIONS_SEED);
  if (Number.isInteger(only) && only > 0) {
    test(`random sequences on row actions match the model (seed ${only})`, async ({ page }) => runSequence(page, only));
    return;
  }
  for (let t = 0; t < TESTS; t++) {
    const seeds = Array.from({ length: perTest }, (_, n) => 1112_300 + t * perTest + n);
    test(`random sequences on row actions match the model (seeds ${seeds[0]}-${seeds[seeds.length - 1]})`, async ({ page }) => {
      test.setTimeout(240_000);
      for (const seed of seeds) await runSequence(page, seed);
    });
  }
});
