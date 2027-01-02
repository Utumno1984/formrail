// The "repeat" scenario: the sheet of the Combobox opened and closed many times in one page. Each touch is recorded from
// before it to after it (events, scroll, calls by the page), so a move at the touch on the field is told from one at the
// close. A page that moved is put back before the next cycle: otherwise only the first move could be seen.
import { appendFileSync, writeFileSync } from 'node:fs';
import { PATCH } from './jump.mjs';
import { DRAIN, INSTALL, MEASURE } from './picker.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const centre = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
const round = (n) => Math.round(n * 10) / 10;
const WAYS = ['row', 'x', 'outside'];
const CYCLES = Number(process.env.CYCLES ?? 12);
const BUDGET = Number(process.env.BUDGET_MIN ?? 38) * 60000;
const SCROLLS = `(() => { if (!window.__sc) { window.__sc = true; for (const t of ['scroll', 'selectionchange', 'contextmenu']) window.addEventListener(t, (e) => { if (t !== 'scroll' || e.target === document) window.__dc.ev.push({ t: Math.round(performance.now()), type: t, target: 'page', sy: Math.round(scrollY * 10) / 10 }); }, true); } return true; })()`;
// A row that is not the chosen one and that a touch on its centre would reach.
const ROW = `(() => { for (const o of document.querySelectorAll('[role=dialog] [role=option]')) { if (o.getAttribute('aria-selected') === 'true') continue; const r = o.getBoundingClientRect(); const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; if (y - r.height / 2 < visualViewport.offsetTop || y + 12 > visualViewport.offsetTop + visualViewport.height) continue; const hit = document.elementFromPoint(x, y); if (hit && o.contains(hit)) return { text: o.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom }; } return null; })()`;
const GO = `(() => { const r = document.getElementById('go').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`;

export async function runRepeat(b, { out, device, url, result }) {
  const cases = (result.cases = []);
  result.steps = [];
  const began = Date.now();
  const log = (...a) => console.log(`[${device}]`, ...a);
  const save = () => writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 1));
  let photos = 0;
  const photo = async (name) => { if (photos++ < 90) await b.screenshot(`${out}/${name.replace(/[^a-z0-9]+/gi, '-')}.png`).catch((e) => log('photo', e.message.slice(0, 150))); };
  const measure = () => b.evaluate(MEASURE);
  let map;
  // The touch and all that followed it, with times from the first event.
  const touch = async ([x, y], wait) => {
    const { vv } = await measure();
    await b.evaluate(DRAIN);
    await b.evaluate('window.__take()');
    const nx = map.ox + x * map.k, ny = map.oy + (y - vv.top) * map.k;
    await b.tap(nx, ny);
    await sleep(wait);
    return async () => {
      const { ev } = await b.evaluate(DRAIN);
      const { t0, calls, frames } = await b.evaluate('window.__take()');
      const down = ev.find((e) => e.type === 'pointerdown');
      const off = down ? round(Math.hypot(down.x - x, down.y - y)) : null;
      if (off > 2.5) { map = { k: map.k, ox: nx - down.x * map.k, oy: ny - (down.y - down.oy) * map.k }; log('touch off by', off, 'map', JSON.stringify(map)); }
      const zero = down ? down.t : t0;
      return {
        off, click: ev.some((e) => e.type === 'click'), cancelled: ev.some((e) => e.type === 'pointercancel'),
        ev: ev.filter((e) => !/touch|mouse/.test(e.type)).map((e) => `${Math.round(e.t - zero)}:${e.type} ${e.type === 'scroll' ? e.sy : e.target}`.slice(0, 70)),
        calls: calls.map((c) => ({ ...c, t: Math.round(c.t + t0 - zero), stack: c.stack.slice(1, 4) })),
        frames: frames.map(([t, ...rest]) => [Math.round(t + t0 - zero), ...rest])
      };
    };
  };
  const load = async (address, variant) => {
    await b.goto(address);
    await sleep(1200);
    for (let i = 0; i < 60; i++) {
      if (await b.evaluate(`!!document.querySelector('[data-testid=carrier]')`).catch(() => false)) break;
      await sleep(700);
    }
    await sleep(1000);
    for (const script of [INSTALL, SCROLLS, PATCH(variant), 'window.__start()']) await b.evaluate(script);
    if (variant.includes('readonly')) await b.evaluate(`(document.querySelector('[data-testid=carrier]').readOnly = true)`);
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
    map = { k, ox: nx - down.x * k, oy: ny - (down.y - down.oy) * k };
    log('map', JSON.stringify(map));
  };
  const to = async (y) => { await b.evaluate(`(window.scrollTo(0, ${y}), true)`); await sleep(500); return measure(); };
  // Where the page has to be for the field to be there: a part of the height, or right above the lower edge.
  const place = async (where) => {
    const m = await measure();
    if (typeof where === 'object') return where.y;
    const y = m.scrollY + (where === 'bottom' ? m.field.bottom - (m.innerHeight - 40) : (m.field.top + m.field.bottom) / 2 - where * m.innerHeight);
    return Math.max(0, Math.round(y));
  };
  const closing = async (way, name) => {
    const tries = [];
    for (let i = 0; i < 3; i++) {
      const m = await measure();
      let at;
      if (way === 'x') at = centre(m.close);
      else if (way === 'outside') {
        if (m.panel.top - m.vv.top < 20) throw new Error(`no room outside: ${JSON.stringify(m.panel)}`);
        at = [m.innerWidth / 2, (m.panel.top + m.vv.top) / 2];
      } else {
        const r = await b.evaluate(ROW);
        if (!r) throw new Error(`no row to touch: ${JSON.stringify(m)}`);
        at = centre(r);
      }
      const read = await touch(at, 1400);
      let now;
      for (let k = 0; k < 8; k++) { now = await measure(); if (now.panelState === null && now.active === 'FIELD') break; await sleep(400); }
      await sleep(1000);
      now = await measure();
      tries.push(await read());
      if (now.panelState === null) return { tries, after: now };
    }
    throw new Error(`${name}: did not close by ${way}: ${JSON.stringify(tries.map((t) => t.ev))}`);
  };
  const run = async ({ name, variant, where, above = 900, plain, count = CYCLES }) => {
    if (Date.now() - began > BUDGET) { log('no time left for', name); cases.push({ name, skipped: true }); return; }
    const row = { name, cycles: [] };
    cases.push(row);
    try {
      await load(plain ? `${new URL('/minimal.html', url).href}?ps=1` : url.replace('above:300', `above:${above}`), variant);
      if (plain) await b.evaluate(`(document.getElementById('a').style.marginTop = '900px')`);
      const home = (row.home = await place(where));
      let m = await to(home);
      row.start = { y: m.scrollY, field: m.field, innerHeight: m.innerHeight };
      let last = null;
      for (let i = 0; i < count; i++) {
        const way = WAYS[i % 3];
        const c = { i: i + 1, way: plain ?? way, taps: [] };
        row.cycles.push(c);
        m = await measure();
        c.rest = last === null ? 0 : round(m.scrollY - last);
        if (Math.abs(m.scrollY - home) > 0.5) { c.putBack = round(home - m.scrollY); m = await to(home); }
        if (plain === 'code') {
          const read = await touch(centre(await b.evaluate(GO)), 1500);
          c.code = await read();
          const now = await measure();
          c.atCode = round(now.scrollY - m.scrollY);
          if (Math.abs(now.scrollY - home) > 0.5) m = await to(home); else m = now;
        }
        for (let k = 0; k < (plain ? 1 : 4); k++) {
          const before = m;
          const at = [before.field.left + before.field.width * [0.5, 0.5, 0.15, 0.85][(i + k) % 4], (before.field.top + before.field.bottom) / 2];
          const hadFocus = before.active === 'FIELD';
          const caret = hadFocus ? await b.evaluate('[document.activeElement.selectionStart, document.activeElement.selectionEnd, document.activeElement.value.length]') : null;
          const read = await touch(at, 1700);
          m = await measure();
          const t = { part: [0.5, 0.5, 0.15, 0.85][(i + k) % 4], hadFocus, caret, before: { y: before.scrollY, top: before.field.top, active: before.active }, after: { y: m.scrollY, top: m.field.top, active: m.active, vvTop: m.vv.top, vvH: m.vv.height }, moved: round(m.scrollY - before.scrollY), open: m.panelState === 'open', ...(await read()) };
          c.taps.push(t);
          if (!t.click) await photo(`${name} ${i + 1} no click ${k + 1}`);
          else if (Math.abs(t.moved) > 1) await photo(`${name} ${i + 1} moved at the touch`);
          if (plain || t.open) break;
          if (Math.abs(m.scrollY - home) > 0.5) m = await to(home);
        }
        if (plain) { last = m.scrollY; continue; }
        if (m.panelState !== 'open') throw new Error(`cycle ${i + 1}: the sheet did not open`);
        if (i === 1) await photo(`${name} ${i + 1} open`);
        const open = m;
        const { tries, after } = await closing(way, `${name} ${i + 1}`);
        last = after.scrollY;
        c.close = { tries, before: { y: open.scrollY, top: open.field.top }, after: { y: after.scrollY, top: after.field.top, active: after.active, value: after.fieldValue, vvTop: after.vv.top, innerHeight: after.innerHeight }, moved: round(after.scrollY - open.scrollY) };
        if ([0, 5, count - 1].includes(i) || Math.abs(c.close.moved) > 1) await photo(`${name} ${i + 1} closed by ${way}`);
        save();
      }
    } catch (e) { row.error = e.stack.slice(0, 900); log('ERROR', name, row.error); await photo(`error ${name}`); }
    log('CASE', name, JSON.stringify(row.cycles.map((c) => [c.i, c.way, c.rest, c.taps.map((t) => `${t.click ? 'click' : 'NO CLICK'} ${t.moved}`), c.close?.moved])));
    save();
  };

  await load(url, 'none');
  await calibrate();
  // The first keyboard can come with a tip over it: shown and closed before what counts.
  await (await touch(centre((await measure()).field), 2500))();
  await b.dismissTips?.(log);

  for (const c of [
    { name: 'fix, field at the bottom', variant: 'fix', where: 'bottom' },
    { name: 'none, field at the bottom', variant: 'none', where: 'bottom' },
    { name: 'plain low, focus from code', variant: 'none', where: 0.8, plain: 'code' },
    { name: 'plain low, touched again', variant: 'none', where: 0.8, plain: 'touch' },
    { name: 'fix, field at the top', variant: 'fix', where: 0.25 },
    { name: 'none, field at the top', variant: 'none', where: 0.25, count: Math.ceil(CYCLES / 2) },
    { name: 'plain top, focus from code', variant: 'none', where: 0.25, plain: 'code' },
    { name: 'fix, as in the run before', variant: 'fix', where: { y: 90 }, above: 300 },
    { name: 'fix and readonly, field at the bottom', variant: 'fix readonly', where: 'bottom' },
  ]) await run(c);

  const list = (xs) => (xs.length ? xs.join(' ') : '-');
  const line = (r) => {
    if (r.skipped) return `| ${r.name} | no time | | | | | |`;
    const taps = r.cycles.flatMap((c) => c.taps), again = taps.filter((t) => t.hadFocus);
    return `| ${r.name}${r.error ? ' (ERROR)' : ''} | ${r.cycles.length} | ${list(taps.filter((t) => t.click).map((t) => t.moved))} | ${list(taps.filter((t) => !t.click).map((t) => t.moved))} | ${WAYS.map((w) => `${w}: ${list(r.cycles.filter((c) => c.close && c.way === w).map((c) => c.close.moved))}`).join('; ')} | ${list(r.cycles.map((c) => c.rest).filter(Boolean))} | ${again.filter((t) => !t.click).length} of ${again.length} |`;
  };
  const text = [`### ${device}: ${result.browser}, ${result.os}, ${result.device}`, '', '| case | cycles | moved at a touch with a click | moved at a touch with no click | moved at the close | moved between | no click, field had the focus |', '|---|---|---|---|---|---|---|', ...cases.map(line)].join('\n');
  console.log(text);
  save();
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
}
