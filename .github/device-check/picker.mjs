// The "picker" scenario: the sheet of options of a Combobox, with real touches and the real on-screen keyboard.
// Every touch is sent in native coordinates; what the page received is recorded and compared with what was meant.
// A failed step does not stop the others: results are reported, not judged by the exit code.
import { appendFileSync, writeFileSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const INSTALL = `(() => {
  if (window.__dc) return true;
  const dc = window.__dc = { ev: [], vv: [] };
  const name = (n) => {
    if (!n || n === document || n === window) return String(n && n.nodeName || 'window');
    const c = n.closest && n.closest('button,[role=option],input,label');
    const el = c || n;
    return (c && c !== n ? n.tagName.toLowerCase() + ' in ' : '') + el.tagName.toLowerCase() + (el.getAttribute('role') ? '[' + el.getAttribute('role') + ']' : '') +
      (el.dataset && el.dataset.testid ? '#' + el.dataset.testid : '') + ' "' + (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 28) + '"';
  };
  const now = () => Math.round(performance.now());
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click', 'focusin', 'focusout', 'input', 'keydown', 'compositionstart'])
    window.addEventListener(type, (e) => {
      const r = { t: now(), type, target: name(e.target) };
      if ('clientX' in e) Object.assign(r, { x: Math.round(e.clientX * 10) / 10, y: Math.round(e.clientY * 10) / 10 });
      if (type === 'pointerdown') Object.assign(r, { w: Math.round(e.width), h: Math.round(e.height), pt: e.pointerType, ox: visualViewport.offsetLeft, oy: visualViewport.offsetTop, s: visualViewport.scale });
      // What is drawn at that point, whatever the browser says the target is.
      if ('clientX' in e) r.under = name(document.elementFromPoint(e.clientX, e.clientY));
      if (type === 'input') r.value = e.target.value;
      if (type === 'keydown') r.key = e.key + '/' + e.keyCode;
      if (dc.ev.length < 3000) dc.ev.push(r);
    }, true);
  const vv = (what) => () => { if (dc.vv.length < 3000) dc.vv.push({ t: now(), what, h: Math.round(visualViewport.height), top: Math.round(visualViewport.offsetTop * 10) / 10, s: Math.round(visualViewport.scale * 1000) / 1000, y: Math.round(scrollY * 10) / 10 }); };
  visualViewport.addEventListener('resize', vv('vv resize'));
  visualViewport.addEventListener('scroll', vv('vv scroll'));
  window.addEventListener('scroll', vv('page scroll'));
  return true;
})()`;

export const DRAIN = `(() => { const d = window.__dc; if (!d) return { ev: [], vv: [], lost: true }; const r = { ev: d.ev, vv: d.vv }; d.ev = []; d.vv = []; return r; })()`;

export const MEASURE = `(() => {
  const n = (v) => Math.round(v * 10) / 10;
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: n(r.top), bottom: n(r.bottom), left: n(r.left), right: n(r.right), width: n(r.width), height: n(r.height) }; };
  const vv = visualViewport;
  const panel = document.querySelector('[role=dialog][data-presentation=sheet]');
  const list = panel && panel.querySelector('[role=listbox]');
  const scroller = list && list.parentElement;
  const search = panel && panel.querySelector('input');
  const chosen = panel && panel.querySelector('[role=option][aria-selected=true]');
  const clear = panel && [...panel.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Clear');
  const close = panel && panel.querySelector('[data-rop-picker-close]');
  const whole = (el, within) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.height) return false;
    const top = Math.max(vv.offsetTop, within ? within.getBoundingClientRect().top : -1e9), bottom = Math.min(vv.offsetTop + vv.height, within ? within.getBoundingClientRect().bottom : 1e9);
    return r.top >= top - 1 && r.bottom <= bottom + 1 && [r.top + 3, (r.top + r.bottom) / 2, r.bottom - 3].every((y) => { const hit = document.elementFromPoint((r.left + r.right) / 2, y); return !!hit && el.contains(hit); });
  };
  const a = document.activeElement;
  const field = document.querySelector('[data-testid=carrier]');
  const log = document.querySelector('[data-testid=log]');
  const options = panel ? [...panel.querySelectorAll('[role=option]')] : [];
  return {
    innerWidth, innerHeight, screenW: screen.width, screenH: screen.height, dpr: devicePixelRatio,
    vv: { height: n(vv.height), width: n(vv.width), top: n(vv.offsetTop), left: n(vv.offsetLeft), pageTop: n(vv.pageTop), scale: Math.round(vv.scale * 1000) / 1000 },
    scrollY: n(scrollY), panelState: panel ? panel.dataset.state : null, panelKeyboard: !!panel && panel.hasAttribute('data-keyboard'),
    panel: rect(panel), panelScroll: panel ? [n(panel.scrollTop), panel.scrollHeight - panel.clientHeight] : null,
    search: rect(search), searchWhole: whole(search), searchValue: search ? search.value : null, searchFont: search ? getComputedStyle(search).fontSize : null,
    list: rect(scroller), listScroll: scroller ? [n(scroller.scrollTop), scroller.scrollHeight - scroller.clientHeight] : null,
    chosen: rect(chosen), chosenText: chosen ? chosen.textContent.trim() : null, chosenWhole: whole(chosen, scroller),
    options: options.length, firstOptions: options.slice(0, 3).map((o) => o.textContent.trim()),
    visibleOptions: options.filter((o) => whole(o, scroller)).map((o) => o.textContent.trim()),
    clear: rect(clear), clearWhole: whole(clear), close: rect(close), closeWhole: whole(close),
    field: rect(field), fieldValue: field ? field.value : null,
    active: !a ? null : a === search ? 'SEARCH' : a === field ? 'FIELD' : a === panel ? 'PANEL' : a.tagName + (a.getAttribute('role') ? '[' + a.getAttribute('role') + ']' : ''),
    log: log ? log.textContent : null
  };
})()`;

const centre = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
const has = (log, text) => (log ?? '').split(';').filter((x) => x.startsWith(text)).length;

export async function runPicker(b, { out, device, url, result }) {
  const steps = (result.steps = []);
  let current;
  let map = null; // css -> native: native = o + (client - visual viewport offset) * k * scale
  let shot = 0;
  const log = (...a) => console.log(`[${device}]`, ...a);
  const check = (name, ok, detail) => { current.checks.push({ name, ok, detail }); log(ok === true ? 'PASS' : ok === false ? 'FAIL' : 'INFO', current.name, '|', name, '|', typeof detail === 'string' ? detail : JSON.stringify(detail)); };
  const note = (name, detail) => check(name, null, detail);
  const photo = async (name) => { const file = `${String(++shot).padStart(2, '0')}-${name}.png`; try { await b.screenshot(`${out}/${file}`); } catch (e) { log('photo failed', e.message.slice(0, 200)); } (current ?? {}).photos?.push(file); };
  const measure = async (name) => {
    // Still for 1.5 s: the first keyboard of a device comes late, and the page follows it a moment later.
    let last, text, since = Date.now();
    const end = Date.now() + 15000;
    await sleep(500);
    while (Date.now() < end) {
      const next = await b.evaluate(MEASURE);
      const t = JSON.stringify(next);
      if (t === text && Date.now() - since > 1500) break;
      if (t !== text) { last = next; text = t; since = Date.now(); }
      await sleep(300);
    }
    last.keyboard = { native: await b.keyboardShown().catch((e) => `? ${e.message.slice(0, 120)}`), covers: Math.round(last.innerHeight - last.vv.height * last.vv.scale) };
    last.keyboardUp = last.keyboard.native === true && last.keyboard.covers > 100;
    if (name) { current.measures.push({ name, ...last }); log('MEASURE', current.name, name, JSON.stringify(last)); }
    return last;
  };
  const drain = async (name) => {
    const d = await b.evaluate(DRAIN);
    if (name) { current.events.push({ name, ...d }); log('EVENTS', current.name, name, JSON.stringify(d)); }
    return d;
  };
  const native = (x, y, vv) => [map.ox + (x - vv.left) * map.k * vv.scale, map.oy + (y - vv.top) * map.k * vv.scale];
  // A real touch at a point of the page. The first pointerdown says where it went; a wrong map is corrected for the next.
  const tap = async (x, y, name, { wait = 1200, send } = {}) => {
    await drain();
    const { vv } = await b.evaluate(MEASURE);
    const [nx, ny] = native(x, y, vv);
    await (send ? send(x, y) : b.tap(nx, ny));
    await sleep(wait);
    const d = await drain(name);
    const down = d.ev.find((e) => e.type === 'pointerdown');
    const error = down ? [Math.round((down.x - x) * 10) / 10, Math.round((down.y - y) * 10) / 10] : null;
    log('TAP', current.name, name, `meant ${x.toFixed(1)},${y.toFixed(1)} native ${nx.toFixed(1)},${ny.toFixed(1)} got`, down ? `${down.x},${down.y} ${down.target} (${down.pt} ${down.w}x${down.h})` : 'NO pointerdown');
    if (error && !send && Math.hypot(...error) > 2.5) {
      note(`the touch "${name}" was off`, { error });
      map.ox = nx - (down.x - down.ox) * map.k * down.s; map.oy = ny - (down.y - down.oy) * map.k * down.s;
    }
    return { ev: d.ev, down, error, clicks: d.ev.filter((e) => e.type === 'click'), vvLog: d.vv };
  };
  // Two touches at known places of the screen, on the empty part of the page above the fields.
  const calibrate = async () => {
    const m = await b.evaluate(MEASURE);
    const k = b.nativeScale ?? m.dpr;
    const points = [];
    for (const [fx, fy] of [[0.3, 0.25], [0.7, 0.3]]) {
      const nx = Math.round(m.screenW * k * fx), ny = Math.round(m.screenH * k * fy);
      await drain();
      await b.tap(nx, ny);
      await sleep(900);
      const d = await drain(`calibration ${nx},${ny}`);
      const down = d.ev.find((e) => e.type === 'pointerdown');
      if (down) points.push({ nx, ny, ...down });
    }
    if (!points.length) throw new Error('calibration: the page received no touch');
    const p = points[0];
    map = { k, ox: p.nx - (p.x - p.ox) * k, oy: p.ny - (p.y - p.oy) * k };
    const q = points[1];
    note('calibration', { map, points: points.map((e) => [e.nx, e.ny, e.x, e.y, e.target]), measuredScale: q ? [(q.nx - p.nx) / (q.x - p.x), (q.ny - p.ny) / (q.y - p.y)] : null });
  };
  const waitFor = async (expression, ms = 60000) => {
    const end = Date.now() + ms;
    for (;;) {
      if (await b.evaluate(expression).catch(() => false)) return;
      if (Date.now() > end) throw new Error(`not there: ${expression}`);
      await sleep(700);
    }
  };
  const fresh = async (address = url, ready = `!!document.querySelector('[data-testid=carrier]')`) => {
    await b.goto(address);
    await sleep(1500);
    await waitFor(ready);
    await sleep(1200);
    await b.evaluate(INSTALL);
    // Set-up, not a gesture: the page starts from a place that is not its top, so a jump can be seen both ways.
    await b.evaluate('(window.scrollTo(0, 90), true)');
    await sleep(500);
    await drain();
  };
  const openSheet = async (name) => {
    const m = await b.evaluate(MEASURE);
    const t = await tap(...centre(m.field), name, { wait: 2200 });
    await b.dismissTips?.(log);
    return { before: m, t, after: await measure(name) };
  };
  const step = async (name, fn) => {
    current = { name, checks: [], measures: [], events: [], photos: [] };
    steps.push(current);
    log('STEP', name);
    try { await fn(); } catch (error) {
      current.error = error.stack.slice(0, 900);
      log('ERROR', name, current.error);
      await photo(`error-${name.slice(0, 2).trim()}`);
    }
    writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 1));
  };
  const closedChecks = (m, log_, before) => {
    check('the sheet is closed', m.panelState === null, { state: m.panelState });
    check('the keyboard is down', m.keyboard.native !== true && m.keyboard.covers < 60, m.keyboard);
    check('the page is where it was', Math.abs(m.scrollY - before.scrollY) <= 1 && Math.abs(m.vv.top) <= 1 && m.vv.scale === 1, { before: before.scrollY, after: m.scrollY, vv: m.vv });
    check('the field has the focus', m.active === 'FIELD', m.active);
  };

  let before;
  await step('a first touch opens', async () => {
    await fresh();
    await calibrate();
    await photo('a-before');
    const { before: b0, t, after } = await openSheet('first touch');
    before = b0;
    await photo('a-open');
    const first = t.vvLog.find((e) => e.what === 'vv resize');
    check('the sheet is open', after.panelState === 'open', after.panelState);
    check('the focus is in the search', after.active === 'SEARCH', after.active);
    check('the keyboard is up at the first touch', after.keyboardUp, { ...after.keyboard, firstResize: first && first.t - (t.down?.t ?? 0), vv: after.vv, innerHeight: after.innerHeight });
    check('the whole search is visible', after.searchWhole, { search: after.search, vv: after.vv });
    check('the chosen row is visible', after.chosenWhole, { text: after.chosenText, chosen: after.chosen, list: after.list });
    check('no zoom', after.vv.scale === 1 && t.vvLog.every((e) => e.s === 1), { scale: after.vv.scale, font: after.searchFont });
    check('the page did not move', after.scrollY === b0.scrollY, { before: b0.scrollY, after: after.scrollY });
  });

  await step('b typing mar', async () => {
    await drain();
    current.typing = await b.type('mar', log, true);
    await sleep(800);
    await drain('typing');
    const m = await measure('after mar');
    await photo('b-mar');
    check('the search has the text', (m.searchValue ?? '').toLowerCase() === 'mar', { value: m.searchValue, how: current.typing });
    check('one row, Marina Express', m.options === 1 && m.firstOptions[0] === 'Marina Express', m.firstOptions);
    check('it is visible', m.visibleOptions.includes('Marina Express'), m.visibleOptions);
    check('the form heard no change', !has(m.log, 'form change') && !has(m.log, 'value'), m.log);
    check('the keyboard is still up', m.keyboardUp, m.keyboard);
    check('the whole search is visible', m.searchWhole, { search: m.search, vv: m.vv });
  });

  await step('c touch on Marina Express', async () => {
    const r = await b.evaluate(`(() => { const o = [...document.querySelectorAll('[role=dialog] [role=option]')].find((e) => e.textContent.trim() === 'Marina Express'); const r = o.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    const t = await tap(...centre(r), 'row', { wait: 2500 });
    const m = await measure('after the choice');
    await photo('c-chosen');
    check('one value, marina express', has(m.log, 'value') === 1 && has(m.log, 'value marina express') === 1, m.log);
    check('one click', t.clicks.length === 1, t.clicks.map((c) => c.target));
    closedChecks(m, m.log, before);
    check('the field has the new text', m.fieldValue === 'Marina Express', m.fieldValue);
  });

  await step('d closing without a choice', async () => {
    for (const way of ['x', 'page above']) {
      await fresh();
      const { before: b0, after } = await openSheet(`open for ${way}`);
      check(`${way}: open, keyboard up`, after.panelState === 'open' && after.keyboardUp, { state: after.panelState, ...after.keyboard });
      let point = after.close && centre(after.close);
      if (way !== 'x') {
        const room = after.panel.top - after.vv.top;
        note('room above the sheet', { room });
        point = [after.innerWidth * 0.4, after.vv.top + room / 2];
      }
      const t = await tap(...point, way, { wait: 2500 });
      const m = await measure(`after ${way}`);
      await photo(`d-closed-${way.split(' ')[0]}`);
      note(`${way}: what the page received`, t.ev.filter((e) => /pointer|click/.test(e.type)).map((e) => `${e.type} ${e.x},${e.y} ${e.target}`));
      check(`${way}: nothing chosen`, has(m.log, 'value') === 0 && m.fieldValue === 'Meridian Haulage', { log: m.log, field: m.fieldValue });
      closedChecks(m, m.log, b0);
    }
  });

  // The field has the focus after a close: does a touch on it open the sheet again?
  await step('i opening again', async () => {
    await fresh();
    await openSheet('first opening');
    for (const part of [0.5, 0.2, 0.9, 0.5]) {
      let m = await measure();
      if (m.panelState === 'open') { await tap(...centre(m.close), 'x, to open again', { wait: 2500 }); m = await measure(); }
      const tries = [];
      for (let i = 0; i < 4; i++) {
        const f = (await b.evaluate(MEASURE)).field;
        const t = await tap(f.left + f.width * part, (f.top + f.bottom) / 2, `again at ${part}, touch ${i + 1}`, { wait: 1800 });
        const n = await measure();
        tries.push({ click: t.clicks.map((e) => e.target), down: t.down?.target, state: n.panelState, keyboard: n.keyboardUp });
        if (i === 0) await photo(`i-again-${part}`);
        if (n.panelState === 'open') break;
      }
      check(`a touch at ${part} of the field, which has the focus, opens`, tries[0].state === 'open', tries);
    }
    // For comparison: an ordinary input, touched when it has the focus.
    await fresh();
    for (let i = 0; i < 3; i++) {
      const r = await b.evaluate(`(() => { const all = [...document.querySelectorAll('form input')]; const r = all[0].getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
      const t = await tap(...centre(r), `plain input, touch ${i + 1}`, { wait: 2500 });
      note(`plain input, touch ${i + 1}`, { clicks: t.clicks.map((e) => e.target), scrollY: (await b.evaluate(MEASURE)).scrollY });
    }
  });

  const kinds = [['finger', undefined], ...(b.wideTap ? [['wide finger (DevTools, radius 12)', b.wideTap]] : [])];
  // One touch beside a button; true when the sheet has to be opened again.
  const probe = async (kind, send, button, m, c, side, d) => {
    const [cx, cy] = centre(c);
    const [x, y] = side === 'top' ? [cx, c.top - d] : side === 'bottom' ? [cx, c.bottom + d] : side === 'left' ? [c.left - d, cy] : [c.right + d, cy];
    if (x < 0 || x >= m.innerWidth || y < 0) return false;
    const logBefore = m.log;
    const t = await tap(x, y, `${kind} ${button} ${side} ${d}`, { send, wait: 1600 });
    const after = await measure();
    const mine = (e) => (button === 'Clear' ? /button "Clear"/ : /button "Close: /).test(e);
    const of = (type) => t.ev.filter((e) => e.type === type).map((e) => `${e.x ?? ''},${e.y ?? ''} ${e.target}${e.under && e.under !== e.target ? ` (drawn there: ${e.under})` : ''}`);
    const acted = button === 'Clear' ? has(after.log, 'value undefined') > has(logBefore, 'value undefined') : after.panelState !== 'open';
    const on = (type) => t.ev.some((e) => e.type === type && mine(e.target));
    const row = {
      kind, button, side, d, keyboardBefore: m.keyboardUp, keyboardAfter: after.keyboardUp, offBy: t.error,
      pointerdown: of('pointerdown'), pointerup: of('pointerup'), mousedown: of('mousedown'), click: of('click'),
      downOnButton: on('pointerdown'), clickOnButton: on('click'), acted, log: after.log, panel: after.panelState, focus: `${m.active} -> ${after.active}`,
      verdict: `${on('pointerdown') ? 'down ON the button' : t.down ? 'down beside' : 'NO touch'}, ${on('click') ? 'click ON the button' : t.clicks.length ? 'click beside' : 'no click'}, ${acted ? 'acts' : on('click') ? 'LOST' : 'no action'}`
    };
    (current.probes ??= []).push(row);
    log('PROBE', JSON.stringify(row));
    return acted || after.panelState !== 'open';
  };

  await step('e2 beside the close button', async () => {
    for (const up of [true, false]) {
      let again = true;
      for (const [kind, send] of kinds) {
        for (const [side, d] of [['left', 2], ['left', 4], ['left', 6], ['left', 9], ['left', 12], ['left', 20], ['top', 2], ['top', 5], ['right', 2], ['bottom', 1]]) {
          if (again) { await fresh(); await openSheet('open for the close button'); }
          let m = await measure();
          if (up && !m.keyboardUp) { await tap(...centre(m.search), 'search, for the keyboard', { wait: 1500 }); m = await measure(); }
          if (!up && m.keyboard.covers > 60) {
            await b.lowerKeyboard(log, async () => { await tap(m.panel.left + 40, m.panel.top + 20, 'the title, to lower the keyboard'); });
            m = await measure();
          }
          again = await probe(kind, send, 'x', m, m.close, side, d);
        }
      }
    }
  });

  await step('e Clear', async () => {
    let wantFresh = true;
    const ready = async () => {
      let m = wantFresh ? null : await measure();
      if (!m || m.panelState !== 'open' || m.keyboard.covers > 60) {
        await fresh();
        const { after } = await openSheet('open for Clear');
        if (!current.withKeyboard) {
          current.withKeyboard = true;
          note('Clear with the keyboard up', { clear: after.clear, visible: after.clearWhole });
        }
        current.lowered = await b.lowerKeyboard(log, async () => {
          const now = await b.evaluate(MEASURE);
          await tap(now.panel.left + 40, now.panel.top + 20, 'the title, to lower the keyboard');
        });
        m = await measure('keyboard lowered');
        note('keyboard lowered by', { how: current.lowered, active: m.active, ...m.keyboard, clear: m.clear });
      }
      wantFresh = false;
      return m;
    };
    let m = await ready();
    await photo('e-clear-visible');
    check('Clear is visible without the keyboard', m.clearWhole, { clear: m.clear, panel: m.panel, vv: m.vv });
    const probes = [];
    for (const d of [2, 4, 6, 9, 12]) probes.push(['top', d]);
    for (const side of ['left', 'right']) for (const d of [2, 4, 6, 9, 12, 15]) probes.push([side, d]);
    for (const [kind, send] of kinds) {
      for (const [side, d] of probes) {
        m = await ready();
        if (await probe(kind, send, 'Clear', m, m.clear, side, d)) wantFresh = true;
      }
    }
    wantFresh = true;
    m = await ready();
    const t = await tap(...centre(m.clear), 'centre of Clear', { wait: 2500 });
    const after = await measure('after Clear');
    await photo('e-cleared');
    check('the centre clears once', has(after.log, 'value') === 1 && has(after.log, 'value undefined') === 1 && t.clicks.length === 1, { log: after.log, clicks: t.clicks.map((e) => e.target) });
    check('the field is empty', after.fieldValue === '', after.fieldValue);
    closedChecks(after, after.log, { scrollY: 90 });
  });

  await step('f scrolling the list with the keyboard up', async () => {
    await fresh();
    const { before: b0, after } = await openSheet('open to scroll');
    check('open, keyboard up', after.panelState === 'open' && after.keyboardUp, { state: after.panelState, ...after.keyboard });
    const drag = async (name, dir, speed) => {
      const m = await b.evaluate(MEASURE);
      // Away from the keyboard: on iOS the strip above it does not pass the touch on.
      const top = Math.max(m.list.top, m.search.bottom) + 8, bottom = Math.min(m.list.bottom, m.vv.top + m.vv.height) - 30;
      const x = m.innerWidth * 0.5;
      const [from, to] = dir > 0 ? [bottom, top] : [top, bottom];
      await drain();
      await b.drag(...native(x, from, m.vv), ...native(x, to, m.vv), speed);
      await sleep(1500);
      const d = await drain(name);
      const n = await measure(name);
      const tops = d.vv.map((e) => e.top), ys = d.vv.map((e) => e.y);
      note(`${name}: moved`, { finger: Math.round(from - to), list: [m.listScroll, n.listScroll], panelTop: [m.panel.top, n.panel.top], clicks: d.ev.filter((e) => e.type === 'click').length, types: [...new Set(d.ev.map((e) => e.type))] });
      check(`${name}: nothing chosen, still open`, has(n.log, 'value') === 0 && n.panelState === 'open', { log: n.log, state: n.panelState });
      check(`${name}: the page did not move`, n.scrollY === b0.scrollY && Math.abs(n.vv.top - m.vv.top) <= 1 && ys.every((y) => Math.abs(y - b0.scrollY) <= 1), { scrollY: n.scrollY, vvTop: [m.vv.top, n.vv.top], seenVvTop: tops.length ? [Math.min(...tops), Math.max(...tops)] : [], seenY: ys.length ? [Math.min(...ys), Math.max(...ys)] : [] });
      check(`${name}: keyboard and search still there`, n.keyboardUp && n.searchWhole, { ...n.keyboard, search: n.search, active: n.active });
      return [m, n];
    };
    const [m1, n1] = await drag('slow, to the rows above', -1, 'slow');
    check('the list follows the finger', n1.listScroll[0] < m1.listScroll[0], [m1.listScroll, n1.listScroll]);
    await photo('f-scrolled');
    const [m2, n2] = await drag('slow, to the rows below', 1, 'slow');
    check('the list follows the finger back', n2.listScroll[0] > m2.listScroll[0], [m2.listScroll, n2.listScroll]);
    for (let i = 0; i < 4; i++) await drag(`fast, to the end ${i + 1}`, 1, 'fast');
    await drag('at the end, further', 1, 'slow');
    await photo('f-end');
  });

  await step('g rotation', async () => {
    await fresh();
    const { after } = await openSheet('open to turn');
    check('open, keyboard up', after.panelState === 'open' && after.keyboardUp, { state: after.panelState, ...after.keyboard });
    await drain();
    await b.rotate('LANDSCAPE');
    await sleep(3500);
    await drain('rotation');
    const m = await measure('landscape');
    await photo('g-landscape');
    check('the page turned', m.innerWidth > m.innerHeight, [m.innerWidth, m.innerHeight]);
    check('still open', m.panelState === 'open', m.panelState);
    check('the whole search is visible', m.searchWhole, { search: m.search, vv: m.vv, keyboard: m.keyboard });
    note('focus and keyboard', { active: m.active, ...m.keyboard });
    check('at least one whole row is visible', m.visibleOptions.length > 0, { visible: m.visibleOptions, list: m.list, chosen: m.chosenWhole });
    check('the close button is visible', m.closeWhole, m.close);
    // The map of the turned screen: from where the system says the search is, then from what the page receives.
    const guess = await b.landscapeGuess(m, log);
    note('first guess for the turned screen', guess);
    map = { k: map.k, ...guess };
    for (let i = 0; i < 2; i++) await tap(...centre((await b.evaluate(MEASURE)).search), `search, turned ${i + 1}`);
    const s = await measure('search touched');
    await photo('g-landscape-search');
    check('a touch on the search: keyboard up, search visible', s.keyboardUp && s.searchWhole && s.active === 'SEARCH', { ...s.keyboard, search: s.search, active: s.active, rows: s.visibleOptions });
    current.typing = await b.type('pol', log);
    let p = await measure('landscape, pol');
    await photo('g-landscape-pol');
    check('typing filters', p.options === 1 && p.firstOptions[0] === 'Polar Line', { value: p.searchValue, options: p.firstOptions });
    note('room for the rows with the keyboard up', { visible: p.visibleOptions, list: p.list, searchBottom: p.search.bottom, vv: p.vv, listScroll: p.listScroll, panelScroll: p.panelScroll });
    if (!p.visibleOptions.includes('Polar Line')) {
      current.lowered = await b.lowerKeyboard(log, async () => { const now = await b.evaluate(MEASURE); await tap(now.panel.left + 40, now.search.top + 20, 'the title, to lower the keyboard'); });
      p = await measure('landscape, pol, keyboard lowered');
      await photo('g-landscape-pol-lowered');
    }
    check('the row is visible', p.visibleOptions.includes('Polar Line'), { visible: p.visibleOptions, list: p.list, vv: p.vv });
    const r = await b.evaluate(`(() => { const r = document.querySelector('[role=dialog] [role=option]').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    if (!p.visibleOptions.length) throw new Error('no whole row to touch');
    await tap(...centre(r), 'row, turned', { wait: 2500 });
    const e = await measure('landscape, chosen');
    await photo('g-landscape-chosen');
    check('the touch chooses once and closes', has(e.log, 'value') === 1 && has(e.log, 'value polar line') === 1 && e.panelState === null, { log: e.log, field: e.fieldValue, state: e.panelState });
    check('the keyboard is down', e.keyboard.native !== true && e.keyboard.covers < 60, e.keyboard);
  });

  await step('h in a Dialog', async () => {
    await b.rotate('PORTRAIT');
    await sleep(3500);
    map = null;
    await fresh(`${url};inside:dialog`, `[...document.querySelectorAll('button')].some((e) => e.textContent.trim() === 'Edit delivery')`);
    // The page has only its button: a touch below it calibrates.
    await calibrate();
    const button = await b.evaluate(`(() => { const r = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === 'Edit delivery').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    await tap(...centre(button), 'Edit delivery', { wait: 2000 });
    await waitFor(`!!document.querySelector('[data-testid=carrier]')`, 8000);
    await b.evaluate(`(document.querySelector('[data-testid=carrier]').scrollIntoView({ block: 'center' }), true)`);
    await sleep(700);
    const { after } = await openSheet('field in the Dialog');
    await photo('h-dialog-open');
    check('open, keyboard up, focus in the search', after.panelState === 'open' && after.keyboardUp && after.active === 'SEARCH', { state: after.panelState, ...after.keyboard, active: after.active });
    check('search and chosen row visible', after.searchWhole && after.chosenWhole, { search: after.search, chosen: after.chosen, list: after.list, vv: after.vv });
    current.typing = await b.type('mar', log);
    await measure('dialog, mar');
    const r = await b.evaluate(`(() => { const r = document.querySelector('[data-presentation=sheet] [role=option]').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    await tap(...centre(r), 'row, Dialog', { wait: 2500 });
    const m = await measure('dialog, chosen');
    await photo('h-dialog-chosen');
    check('chosen once, sheet closed', has(m.log, 'value') === 1 && m.fieldValue === 'Marina Express' && m.panelState === null, { log: m.log, field: m.fieldValue });
    check('the keyboard is down', m.keyboard.native !== true && m.keyboard.covers < 60, m.keyboard);
    check('the Dialog is still open', await b.evaluate(`!!document.querySelector('[role=dialog]')`), '');
  });

  const rows = [`### ${device}: ${result.browser}, ${result.os}, ${result.device}`, `UA: ${result.userAgent}`, '', '| step | check | result | detail |', '|---|---|---|---|'];
  const cell = (v) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '').replaceAll('|', '/').slice(0, 260);
  for (const s of steps) {
    for (const c of s.checks) rows.push(`| ${s.name} | ${c.name} | ${c.ok === true ? 'pass' : c.ok === null ? 'info' : 'FAIL'} | ${cell(c.detail)} |`);
    for (const p of s.probes ?? []) rows.push(`| ${s.name} | ${p.kind}, ${p.button} ${p.side} ${p.d}px, keyboard ${p.keyboardBefore ? 'up' : 'down'} | ${p.verdict} | ${cell(p)} |`);
    if (s.error) rows.push(`| ${s.name} | error | ERROR | ${cell(s.error)} |`);
  }
  console.log(rows.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${rows.join('\n')}\n`);
}
