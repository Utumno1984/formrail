// The "jump" scenario: who moves the page when the sheet of a Combobox closes. One variant at a time is patched into a
// fresh page; the page is then sampled at every frame from the closing touch on. Results are reported, not judged.
import { appendFileSync, writeFileSync } from 'node:fs';
import { DRAIN, INSTALL, MEASURE } from './picker.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const centre = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];

// `isBack`: the focus given back to the field at the close, the only one on it with no preventScroll.
export const PATCH = (variant) => `(() => {
  const v = ${JSON.stringify(variant)};
  const j = window.__j = { calls: [], frames: [], on: false, t0: 0 };
  const now = () => Math.round(performance.now() - j.t0);
  const field = () => document.querySelector('[data-testid=carrier]');
  const name = (el) => el === window ? 'window' : el === field() ? 'FIELD' : (el.tagName || '?') + '.' + (el.id || el.getAttribute?.('role') || '');
  const stack = () => (new Error().stack || '').split('\\n').slice(1, 9).map((l) => l.replace(/https?:\\/\\/[^/]+\\//, '').slice(0, 130));
  const put = (what, el, arg) => { if (j.on && j.calls.length < 200) j.calls.push({ t: now(), what, on: name(el), arg: arg === undefined ? 'none' : JSON.stringify(arg), y: scrollY, stack: stack() }); };
  const nativeFocus = HTMLElement.prototype.focus;
  const nativeInto = Element.prototype.scrollIntoView;
  const nativeTo = window.scrollTo.bind(window);
  HTMLElement.prototype.focus = function (o) {
    put('focus', this, o);
    const isBack = this === field() && !(o && o.preventScroll) && j.on;
    const go = (opts) => nativeFocus.call(this, opts);
    if (v === 'preventScroll' || v === 'noscroll+nearest') {
      go({ ...o, preventScroll: true });
      if (v === 'noscroll+nearest' && isBack) nativeInto.call(this, { block: 'nearest', inline: 'nearest' });
      return;
    }
    if (!isBack) return go(o);
    if (v.startsWith('fix')) {
      // The proposed correction, as it would be in use-return-focus.ts.
      const r = this.getBoundingClientRect();
      const stays = this.getAttribute('inputmode') === 'none' && r.top >= 0 && r.bottom <= innerHeight;
      put(stays ? 'fix: no scroll' : 'fix: as before', this);
      return go(stays ? { preventScroll: true } : o);
    }
    if (v === 'focus after the keyboard') {
      const end = performance.now() + 1500;
      const look = () => { if (innerHeight - visualViewport.height < 2 || performance.now() > end) { put('late focus', this); go(o); } else requestAnimationFrame(look); };
      return look();
    }
    if (v === 'focus 1s later') return void setTimeout(() => { put('late focus', this); go(o); }, 1000);
    if (v === 'readOnly') { this.readOnly = true; go(o); return void setTimeout(() => { this.readOnly = false; }, 400); }
    if (v === 'not a text control') { const b = document.querySelector('form ~ div button'); return nativeFocus.call(b, o); }
    if (v === 'no inputmode') { this.removeAttribute('inputmode'); return go(o); }
    if (v === 'scroll put back') {
      const y = scrollY;
      addEventListener('scroll', () => nativeTo(0, y), { once: true });
      return go(o);
    }
    return go(o);
  };
  Element.prototype.scrollIntoView = function (o) { put('scrollIntoView', this, o); if (v !== 'scrollIntoView off') return nativeInto.call(this, o); };
  for (const k of ['scrollTo', 'scrollBy', 'scroll']) {
    const w = window[k], e = Element.prototype[k];
    window[k] = function (...a) { put('window.' + k, window, a); return w.apply(window, a); };
    Element.prototype[k] = function (...a) { put(k, this, a); return e.apply(this, a); };
  }
  const top = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
  Object.defineProperty(Element.prototype, 'scrollTop', { ...top, set(x) { put('scrollTop=', this, x); top.set.call(this, x); } });
  let last = '';
  const sample = () => {
    if (!j.on) return;
    const f = field(), r = f && f.getBoundingClientRect(), a = document.activeElement;
    const s = [Math.round(scrollY * 10) / 10, Math.round(visualViewport.offsetTop), Math.round(visualViewport.height), r ? Math.round(r.top * 10) / 10 : null, a === f ? 'FIELD' : name(a)];
    const text = JSON.stringify(s);
    if (text !== last && j.frames.length < 1500) { last = text; j.frames.push([now(), ...s]); }
  };
  const frame = () => { sample(); requestAnimationFrame(frame); };
  frame();
  setInterval(sample, 16);
  window.__start = () => { j.calls.length = j.frames.length = 0; last = ''; j.t0 = performance.now(); j.on = true; return true; };
  // What happened since the last time, with the recording (and so the correction, which needs it) still on.
  window.__take = () => { const r = { t0: j.t0, calls: [...j.calls], frames: [...j.frames] }; window.__start(); return r; };
  window.__stop = () => { j.on = false; return { calls: j.calls, frames: j.frames }; };
  return true;
})()`;

const TABLE = (rows) => ['| case | field before | field after | moved | scrollY | focus | calls by the page |', '|---|---|---|---|---|---|---|', ...rows.map((r) =>
  r.error ? `| ${r.name} | ERROR ${r.error.slice(0, 200).replaceAll('\n', ' ').replaceAll('|', '/')} | | | | | |`
    : `| ${r.name} | ${r.before.top} | ${r.after.top} | ${r.moved} | ${r.before.y} -> ${r.after.y} | ${r.after.active} | ${r.calls.map((c) => `${c.t}:${c.what} ${c.on} ${c.arg}`).join('; ').replaceAll('|', '/').slice(0, 260)} |`)].join('\n');

export async function runJump(b, { out, device, url, result }) {
  const isPhone = device.startsWith('iphone');
  const rows = (result.rows = []);
  const reopen = (result.reopen = []);
  result.steps = [];
  const log = (...a) => console.log(`[${device}]`, ...a);
  const save = () => writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 1));
  const photo = (name) => b.screenshot(`${out}/${name.replace(/[^a-z0-9]+/gi, '-')}.png`).catch((e) => log('photo', e.message.slice(0, 150)));
  const measure = () => b.evaluate(MEASURE);
  const still = async (ms = 600) => {
    let last;
    for (let i = 0; i < 14; i++) { const m = await measure(); const t = JSON.stringify(m); if (t === last) return m; last = t; await sleep(ms); }
    return measure();
  };
  let map, upright;
  // Native coordinates; what the page received corrects the map for the next touch.
  const tap = async (x, y, wait = 1200) => {
    await b.evaluate(DRAIN);
    const nx = map.ox + x * map.k, ny = map.oy + y * map.k;
    await b.tap(nx, ny);
    await sleep(wait);
    const { ev } = await b.evaluate(DRAIN);
    const down = ev.find((e) => e.type === 'pointerdown');
    const off = down ? Math.hypot(down.x - x, down.y - y) : null;
    if (off > 2.5) { map = { k: map.k, ox: nx - down.x * map.k, oy: ny - down.y * map.k }; log('touch off by', Math.round(off), 'map', JSON.stringify(map)); }
    return { off, types: ev.filter((e) => /pointer|click|focus/.test(e.type)).map((e) => `${e.t - ev[0].t}:${e.type} ${e.target}`.slice(0, 70)), click: ev.some((e) => e.type === 'click') };
  };
  const load = async (address, variant, y = 90) => {
    await b.goto(address);
    await sleep(1200);
    for (let i = 0; i < 60; i++) {
      if (await b.evaluate(`!!document.querySelector('[data-testid=carrier], button')`).catch(() => false)) break;
      await sleep(700);
    }
    await sleep(1000);
    await b.evaluate(INSTALL);
    await b.evaluate(PATCH(variant));
    await b.evaluate(`(window.scrollTo(0, ${y}), true)`);
    await sleep(500);
  };
  const calibrate = async () => {
    const m = await measure();
    const k = b.nativeScale ?? m.dpr;
    const [nx, ny] = [Math.round(m.screenW * k * 0.5), Math.round(m.screenH * k * 0.25)];
    await b.evaluate(DRAIN);
    await b.tap(nx, ny);
    await sleep(1000);
    const down = (await b.evaluate(DRAIN)).ev.find((e) => e.type === 'pointerdown');
    if (!down) throw new Error('calibration: no touch');
    map = { k, ox: nx - down.x * k, oy: ny - down.y * k };
    log('map', JSON.stringify(map));
  };
  const open = async (row) => {
    for (let i = 0; i < 4; i++) {
      const m = await measure();
      if (m.panelState === 'open') break;
      const t = await tap(...centre(m.field), 2200);
      await b.dismissTips?.(log);
      (row.opening ??= []).push(t.types);
      if (!t.types.length) await b.closeTips?.();
    }
    const m = await still();
    if (m.panelState !== 'open') throw new Error(`the sheet did not open: ${JSON.stringify(row.opening)}`);
    return m;
  };
  // Touches `at`, records 2.5 s, and says where the field was and is.
  const close = async (row, before, at) => {
    await b.evaluate('window.__start()');
    row.touch = (await tap(...at, 2600)).types;
    Object.assign(row, await b.evaluate('window.__stop()'));
    const m = await still();
    row.before = { y: before.scrollY, top: before.field.top, vvTop: before.vv.top, vvH: before.vv.height, innerHeight: before.innerHeight };
    row.after = { y: m.scrollY, top: m.field.top, centre: (m.field.top + m.field.bottom) / 2, vvTop: m.vv.top, vvH: m.vv.height, active: m.active, state: m.panelState, value: m.fieldValue };
    row.moved = Math.round((m.field.top - before.field.top) * 10) / 10;
    log('CASE', row.name, JSON.stringify({ before: row.before, after: row.after, moved: row.moved }), JSON.stringify(row.frames), JSON.stringify(row.calls));
  };
  const run = async (name, fn) => {
    const row = { name };
    rows.push(row);
    try { await fn(row); } catch (e) { row.error = e.stack.slice(0, 700); log('ERROR', name, row.error); await photo(`error ${name}`); }
    save();
  };
  const lower = async (m) => b.lowerKeyboard(log, async () => { await tap(m.panel.left + 40, m.panel.top + 20); });

  await load(url, 'none');
  await calibrate();
  upright = { ...map };

  const sheet = (name, variant, { y = 90, lowered = false, shot = false } = {}) => run(name, async (row) => {
    await load(url, variant, y);
    const before = await measure();
    let m = await open(row);
    if (lowered) { row.lowered = await lower(m); m = await still(); row.keyboardLeft = m.innerHeight - m.vv.height; }
    await close(row, before, centre(m.close));
    if (shot) await photo(name);
  });
  for (const v of ['none', 'fix', 'fix']) await sheet(`${v} ${rows.length + 1}`, v, { shot: true });
  await sheet('keyboard already down, fix', 'fix', { lowered: true });
  // The field is at 504 of the page.
  const { innerHeight: tall } = await measure();
  for (const [where, y] of [['top', 430], ['middle', 504 + 18 - tall / 2], ['bottom', Math.max(0, 504 + 60 - tall)]])
    for (const v of ['fix']) await sheet(`field at the ${where}, ${v}`, v, { y: Math.max(0, Math.round(y)) });

  const inDialog = (v) => run(`in a Dialog, ${v}`, async (row) => {
    await load(`${url};inside:dialog`, v, 0);
    const r = await b.evaluate(`(() => { const r = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === 'Edit delivery').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    await tap(...centre(r), 2000);
    await b.evaluate(`(document.querySelector('[data-testid=carrier]').scrollIntoView({ block: 'end' }), true)`);
    const before = await still();
    const m = await open(row);
    await close(row, before, centre(m.close));
  });
  await inDialog('fix');

  // The page of two inputs and a button, without the library.
  const plain = new URL('/minimal.html', url).href;
  const bare = (name, query, first = true) => run(`minimal: ${name}`, async (row) => {
    await load(`${plain}?${query}`, 'none', 60);
    const rect = (id) => b.evaluate(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    if (first) { await tap(...centre(await rect('a')), 2200); await b.dismissTips?.(log); }
    const before = await still();
    row.keyboardBefore = before.innerHeight - before.vv.height;
    await close(row, before, centre(await rect('go')));
  });
  // Does a touch on a field that has the focus give a click? Ours after a close, then plain inputs.
  const tries = async (name, target, count, before, first) => {
    try {
      const row = { name, tries: [] };
      reopen.push(row);
      await before();
      for (let i = 0; i < count; i++) {
        if (first) { const g = await b.evaluate(`(() => { const r = document.querySelector('${first}').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`); await tap(...centre(g), 1500); }
        const r = await b.evaluate(`(() => { const e = document.querySelector('${target}'); const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, has: document.activeElement === e }; })()`);
        const t = await tap(r.left + (r.right - r.left) * [0.5, 0.5, 0.15, 0.85][i % 4], (r.top + r.bottom) / 2, 1500);
        const m = await measure();
        row.tries.push({ hadFocus: r.has, click: t.click, open: m.panelState === 'open', types: t.types });
        row.tries.at(-1).selection = await b.evaluate(`(() => { const e = document.activeElement; return [e.selectionStart, e.selectionEnd]; })()`);
        if (!t.click) await photo(`no click ${name} ${i + 1}`);
        if (m.panelState === 'open') { await tap(...centre(m.close), 2500); }
      }
      log('REOPEN', JSON.stringify(row));
    } catch (e) { log('ERROR reopen', name, e.message.slice(0, 300)); reopen.push({ name, error: e.message.slice(0, 300) }); }
    save();
  };
  await tries('Combobox', '[data-testid=carrier]', 12, async () => { await load(url, 'none'); });
  await tries('Combobox, fix', '[data-testid=carrier]', 12, async () => { await load(url, 'fix'); });
  // As ours: the focus comes from code each time, and then the touch.
  await tries('plain input, inputmode none, focus from code', '#b', 12, async () => { await load(`${plain}?x=1`, 'none', 60); }, '#go');
  await tries('plain input, text, focus from code', '#b', 12, async () => { await load(`${plain}?mode=text`, 'none', 60); }, '#go');

  // A screen that turned with the sheet open: the field is then out of view. A row is chosen there.
  const turned = (v) => run(`turned, a row chosen, ${v}`, async (row) => {
    await b.rotate('PORTRAIT');
    await sleep(2500);
    map = { ...upright };
    await load(url, v);
    await open(row);
    await b.rotate('LANDSCAPE');
    await sleep(3500);
    let m = await still();
    const guess = await b.landscapeGuess(m, log);
    map = { k: map.k, ox: guess.ox, oy: guess.oy - (isPhone ? m.vv.top : 0) };
    await b.lowerKeyboard(log, async () => { const now = await measure(); await tap(now.panel.left + 40, now.search.top + 20); });
    m = await still();
    row.keyboardLeft = m.innerHeight - m.vv.height;
    // The title does nothing: touched until the touch lands where it was meant.
    row.aim = [];
    for (let i = 0; i < 3; i++) { m = await measure(); const t = await tap(m.panel.left + 40, (m.search.top + m.search.bottom) / 2); row.aim.push(t.off); if (t.off !== null && t.off <= 2.5) break; }
    m = await still();
    const r = await b.evaluate(`(() => { const l = document.querySelector('[role=dialog] [role=listbox]').parentElement.getBoundingClientRect(); const o = [...document.querySelectorAll('[role=dialog] [role=option]')].find((e) => { const r = e.getBoundingClientRect(); return e.getAttribute('aria-selected') !== 'true' && r.top >= l.top && r.bottom <= Math.min(l.bottom, innerHeight - 30); }); if (!o) return null; const r = o.getBoundingClientRect(); return { text: o.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    if (!r) throw new Error(`no whole row: ${JSON.stringify(m)}`);
    row.chose = r.text;
    await close(row, m, centre(r));
    row.right = row.after.value === r.text && row.after.state === null;
    await photo(`turned ${v}`);
  });
  for (const v of ['none', 'fix']) await turned(v);

  const text = [`### ${device}: ${result.browser}, ${result.os}, ${result.device}`, '', TABLE(rows), '', '| touch on a focused field | tries: had the focus / click / open |', '|---|---|',
    ...reopen.map((r) => `| ${r.name} | ${r.error ?? r.tries.map((t) => `${t.hadFocus ? 'F' : '-'}/${t.click ? 'click' : 'NO CLICK'}/${t.open ? 'open' : '-'}`).join(', ')} |`)].join('\n');
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}
