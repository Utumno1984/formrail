// Temporary check of one page in real mobile browsers: Safari in the iOS Simulator, Chrome in the Android emulator.
// No package dependencies: WebDriver (an Appium server with its XCUITest driver) and the DevTools protocol (Chrome over adb) are spoken directly.
// The job fails only when the device or the page does not load; the measured layout state is reported, not judged.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { runJump } from './jump.mjs';
import { runPicker } from './picker.mjs';
import { runRepeat } from './repeat.mjs';

const [device, url] = process.argv.slice(2);
const isPicker = ['picker', 'jump', 'repeat'].includes(process.env.SCENARIO);
const out = `out/${device}`;
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6, timeout: 180000, ...opts });

const STATE = `(() => {
  const s = document.querySelector('[data-object-page-scroller]');
  const h1 = document.querySelector('h1');
  let header = s && s.querySelector('h1, h2');
  while (header && header.parentElement !== s) header = header.parentElement;
  const max = s ? s.scrollHeight - s.clientHeight : 0;
  return {
    h1: !!h1, scroller: !!s,
    innerWidth, innerHeight,
    visualViewportHeight: Math.round(visualViewport.height * 10) / 10,
    condensed: !!document.querySelector('[data-object-page-condensed]'),
    pinned: !!document.querySelector('[data-object-page-pinned]'),
    headerHeight: header ? Math.round(header.getBoundingClientRect().height * 10) / 10 : null,
    stickyOffset: s ? s.style.getPropertyValue('--rop-object-page-sticky-offset') : null,
    scrollTop: s ? Math.round(s.scrollTop) : 0,
    scrollMax: Math.round(max),
    scrollerHeight: s ? s.clientHeight : null,
    canScrollDown: !!s && s.scrollTop < max - 1,
    canScrollUp: !!s && s.scrollTop > 1,
    windowScrollY: Math.round(scrollY)
  };
})()`;

// ---- Android: Chrome in an already booted emulator ----
async function android() {
  const adb = (...args) => sh('adb', args);
  const shell = (cmd) => adb('shell', cmd);
  shell('settings put global hide_error_dialogs 1');
  shell(`echo '_ --disable-fre --no-first-run --no-default-browser-check --disable-notifications' > /data/local/tmp/chrome-command-line`);
  shell('am set-debug-app --persistent com.android.chrome');
  try { shell('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS'); } catch { /* older image */ }
  shell('settings put system accelerometer_rotation 0');
  shell('settings put system user_rotation 0');
  if (isPicker) shell('settings put secure show_ime_with_hard_keyboard 1');
  if (url.startsWith('http://localhost:')) adb('reverse', 'tcp:8080', 'tcp:8080');
  const open = () => shell(`am start -W -a android.intent.action.VIEW -d '${url}' com.android.chrome`);
  open();
  await sleep(8000);
  adb('forward', 'tcp:9222', 'localabstract:chrome_devtools_remote');

  let ws, id = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      const timer = setTimeout(() => reject(new Error(`timeout: ${method}`)), 30000);
      pending.set(n, (msg) => { clearTimeout(timer); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  for (let attempt = 0; ; attempt++) {
    try {
      const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
      const page = targets.find((t) => t.type === 'page' && t.url.includes('iframe.html'));
      if (!page) throw new Error(`page not open: ${JSON.stringify(targets.map((t) => t.url))}`);
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('websocket error')); });
      break;
    } catch (error) {
      console.log(`waiting for Chrome: ${error.message}`);
      if (attempt > 20) { writeFileSync(`${out}/failure.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 })); throw error; }
      if (attempt % 5 === 4) open();
      await sleep(3000);
    }
  }
  ws.onmessage = (event) => { const msg = JSON.parse(event.data); pending.get(msg.id)?.(msg); pending.delete(msg.id); };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const size = () => {
    const [w, h] = shell('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
    return /mCurrentRotation=ROTATION_(90|270)|mRotation=(1|3)\b/.test(shell('dumpsys window displays')) ? [h, w] : [w, h];
  };
  const version = shell('dumpsys package com.android.chrome').match(/versionName=(\S+)/)?.[1];
  return {
    info: {
      browser: `Chrome ${version}`,
      os: `Android ${shell('getprop ro.build.version.release').trim()} (API ${shell('getprop ro.build.version.sdk').trim()})`,
      device: `emulator, profile ${process.env.AVD_PROFILE}, ${shell('wm size').trim()}, ${shell('wm density').trim()}`
    },
    evaluate,
    screenshot: async (file) => writeFileSync(file, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 })),
    swipeMethod: 'real touch (adb input swipe)',
    // Positive distance (CSS px) scrolls down: the finger moves up. Slow, so there is little fling.
    swipe: async (distance) => {
      const [w, h] = size();
      const dpr = await evaluate('devicePixelRatio');
      const px = Math.round(Math.sign(distance) * Math.min(Math.abs(distance) * dpr + 25, h * 0.45));
      const from = Math.round(h * 0.55 + px / 2);
      shell(`input swipe ${Math.round(w / 2)} ${from} ${Math.round(w / 2)} ${from - px} ${Math.max(300, Math.abs(px))}`);
    },
    rotate: async (to = 'LANDSCAPE') => { shell(`settings put system user_rotation ${to === 'LANDSCAPE' ? 1 : 0}`); },
    goto: async (address) => { await send('Page.navigate', { url: address }); },
    // A press of 60 ms, as a finger does.
    tap: async (x, y) => { const at = `${Math.round(x)} ${Math.round(y)}`; shell(`input touchscreen swipe ${at} ${at} 60`); },
    drag: async (x1, y1, x2, y2, speed) => { shell(`input touchscreen swipe ${[x1, y1, x2, y2].map(Math.round).join(' ')} ${speed === 'fast' ? 90 : 700}`); },
    // adb's finger has no size; this one has, so the browser looks for what is near it. Sent through DevTools.
    wideTap: async (x, y) => {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 12, radiusY: 12 }] });
      await sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    // `touch`: the keys of the keyboard of this image (portrait, 1080x2400), touched one by one.
    type: async (text, log, touch) => {
      const keys = { m: [860, 2025], a: [112, 1870], r: [379, 1715] };
      if (!touch || [...text].some((c) => !keys[c])) { shell(`input text ${text}`); return 'adb shell input text'; }
      for (const c of text) { shell(`input touchscreen swipe ${keys[c].join(' ')} ${keys[c].join(' ')} 60`); await sleep(250); }
      return 'keys of the on-screen keyboard, touched';
    },
    keyboardShown: async () => {
      const state = shell('dumpsys input_method');
      return /mInputShown=true/.test(state);
    },
    lowerKeyboard: async () => { if (!/mInputShown=true/.test(shell('dumpsys input_method'))) return 'it was down'; shell('input keyevent 4'); await sleep(1500); return 'Back key'; },
    landscapeGuess: async (m, log) => {
      try {
        shell('uiautomator dump /sdcard/ui.xml');
        const xml = shell('cat /sdcard/ui.xml');
        writeFileSync(`${out}/landscape-ui.xml`, xml);
        const view = xml.match(/class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]/);
        if (view) return { ox: Number(view[1]), oy: Number(view[2]) };
      } catch (error) { log(`uiautomator: ${error.message.slice(0, 200)}`); }
      const [w, h] = size();
      return { ox: Math.max(0, (w - m.innerWidth * m.dpr) / 2), oy: Math.max(0, h - m.innerHeight * m.dpr) };
    },
    close: async () => ws.close()
  };
}

// ---- iOS: Safari in a Simulator, driven by safaridriver ----
function pickSimulator(kind) {
  const list = JSON.parse(sh('xcrun', ['simctl', 'list', '-j', 'devices', 'runtimes', 'devicetypes']));
  const runtimes = list.runtimes.filter((r) => r.isAvailable && r.identifier.includes('.iOS-'));
  runtimes.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  console.log('iOS runtimes:', runtimes.map((r) => r.version).join(', '));
  const wanted = kind === 'iphone-small' ? [/^iPhone SE/] : [/^iPhone \d+ Pro Max$/];
  for (const pattern of wanted) {
    for (const runtime of runtimes) {
      const found = (list.devices[runtime.identifier] ?? []).filter((d) => d.isAvailable && pattern.test(d.name));
      found.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
      if (found.length) return { udid: found[0].udid, name: found[0].name, ios: runtime.version };
      const type = (runtime.supportedDeviceTypes ?? []).filter((t) => pattern.test(t.name)).pop();
      if (type) {
        const udid = sh('xcrun', ['simctl', 'create', `check ${type.name}`, type.identifier, runtime.identifier]).trim();
        return { udid, name: type.name, ios: runtime.version };
      }
    }
  }
  throw new Error(`no simulator for ${kind}`);
}

async function ios() {
  const sim = pickSimulator(device);
  console.log('simulator', sim);
  if (isPicker) sh('defaults', ['write', 'com.apple.iphonesimulator', 'ConnectHardwareKeyboard', '-bool', 'false']);
  sh('xcrun', ['simctl', 'boot', sim.udid]);
  sh('xcrun', ['simctl', 'bootstatus', sim.udid, '-b'], { timeout: 600000 });
  const server = spawn('appium', ['--port', '4723', '--log-level', 'warn'], { stdio: 'inherit' });
  // node:http, not fetch: building WebDriverAgent can take longer than fetch waits for response headers.
  const wd = (method, path, body) =>
    new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: 4723, method, path, headers: { 'content-type': 'application/json' } }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => {
          const { value } = JSON.parse(text);
          res.statusCode < 300 ? resolve(value) : reject(new Error(`${path}: ${JSON.stringify(value).slice(0, 600)}`));
        });
      });
      req.setTimeout(900000, () => req.destroy(new Error(`timeout: ${path}`)));
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  for (let i = 0; ; i++) {
    try { await wd('GET', '/status'); break; } catch (error) { if (i > 60) throw error; await sleep(2000); }
  }
  const session = await wd('POST', '/session', {
    capabilities: { alwaysMatch: {
      platformName: 'iOS', browserName: 'Safari', 'appium:automationName': 'XCUITest', 'appium:udid': sim.udid,
      'appium:wdaLaunchTimeout': 600000, 'appium:wdaConnectionTimeout': 600000, 'appium:webviewConnectTimeout': 60000,
      'appium:newCommandTimeout': 600, 'appium:isHeadless': true,
      ...(isPicker ? { 'appium:connectHardwareKeyboard': false, 'appium:forceSimulatorSoftwareKeyboardPresence': true } : {}), 'appium:simulatorStartupTimeout': 600000
    } }
  });
  const s = `/session/${session.sessionId}`;
  await wd('POST', `${s}/url`, { url });
  const execute = (script, args = []) => wd('POST', `${s}/execute/sync`, { script, args });
  const evaluate = (expression) => execute(`return ${expression};`);
  const idOf = (element) => Object.values(element)[0];
  const find = async (value) => (await wd('POST', `${s}/elements`, { using: '-ios predicate string', value })).map(idOf);
  let tipsSeen = false;
  const inNative = async (run) => {
    const web = await wd('GET', `${s}/context`);
    await wd('POST', `${s}/context`, { name: 'NATIVE_APP' });
    try { return await run(); } finally { await wd('POST', `${s}/context`, { name: web }); }
  };
  // A first-run tip of Safari can cover the lower half of a small screen and swallow the swipes: close it.
  try {
    await sleep(5000);
    const web = await wd('GET', `${s}/context`);
    await wd('POST', `${s}/context`, { name: 'NATIVE_APP' });
    const close = await wd('POST', `${s}/elements`, { using: '-ios predicate string', value: "type == 'XCUIElementTypeButton' AND (name ==[c] 'close' OR label ==[c] 'close' OR name ==[c] 'xmark')" });
    console.log(`Safari tips to close: ${close.length}`);
    for (const element of close) await wd('POST', `${s}/element/${Object.values(element)[0]}/click`, {}).catch((error) => console.log(`tip: ${error.message.slice(0, 200)}`));
    await wd('POST', `${s}/context`, { name: web });
  } catch (error) {
    console.log(`closing the Safari tip: ${error.message.slice(0, 300)}`);
  }
  const closeTips = () => inNative(async () => {
    for (const id of await find("type == 'XCUIElementTypeButton' AND (name ==[c] 'close' OR label ==[c] 'close' OR name ==[c] 'xmark')")) await wd('POST', `${s}/element/${id}/click`, {}).catch(() => {});
    await sleep(1000);
  }).catch((error) => console.log(`tips: ${error.message.slice(0, 200)}`));
  // Whatever happened there, back to the page.
  for (let i = 0; i < 20; i++) {
    const contexts = await wd('GET', `${s}/contexts`).catch(() => []);
    const web = contexts.find((c) => c !== 'NATIVE_APP');
    if (web && (await wd('POST', `${s}/context`, { name: web }).then(() => evaluate('location.href')).catch(() => ''))) break;
    await sleep(3000);
  }
  return {
    info: { browser: `Safari ${sim.ios} (version in the user agent)`, os: `iOS ${sim.ios}`, device: `Simulator, ${sim.name}` },
    evaluate,
    screenshot: async (file) => {
      sh('xcrun', ['simctl', 'io', sim.udid, 'screenshot', file]);
      // The Simulator's framebuffer stays upright: turn a landscape shot.
      if (await evaluate('innerWidth > innerHeight')) sh('sips', ['-r', '270', file]);
    },
    swipeMethod: 'real touch (XCUITest drag)',
    // Native coordinates are screen points. The hold at the end stops the fling.
    swipe: async (distance) => {
      const { w, h } = await evaluate('({ w: screen.width, h: screen.height })');
      const landscape = await evaluate('innerWidth > innerHeight');
      const [width, height] = landscape ? [Math.max(w, h), Math.min(w, h)] : [w, h];
      const px = Math.round(Math.sign(distance) * Math.min(Math.abs(distance) + 10, height * 0.4));
      const fromY = Math.round(height / 2 + px / 2);
      const x = Math.round(width / 2);
      await execute('mobile: dragFromToWithVelocity', [{ pressDuration: 0.05, holdDuration: 0.3, velocity: 400, fromX: x, fromY, toX: x, toY: fromY - px }]);
    },
    rotate: async (orientation = 'LANDSCAPE') => { await wd('POST', `${s}/orientation`, { orientation }); },
    goto: async (address) => { await wd('POST', `${s}/url`, { url: address }); },
    nativeScale: 1,
    closeTips,
    tap: async (x, y) => { await execute('mobile: tap', [{ x, y }]); },
    drag: async (fromX, fromY, toX, toY, speed) => {
      await execute('mobile: dragFromToWithVelocity', [{ pressDuration: 0.03, holdDuration: speed === 'fast' ? 0 : 0.3, velocity: speed === 'fast' ? 1500 : 250, fromX, fromY, toX, toY }]);
    },
    keyboardShown: async () => execute('mobile: isKeyboardShown', [{}]),
    // The keys of the on-screen keyboard, touched one by one: `mobile: keys` has no effect on an iPhone.
    type: async (text, log) => inNative(async () => {
      const how = [];
      // On its side the keyboard gives its keys in upright coordinates.
      const [keyboard] = await find("type == 'XCUIElementTypeKeyboard'");
      const frame = keyboard ? await wd('GET', `${s}/element/${keyboard}/rect`) : null;
      const turned = !!frame && frame.height > frame.width;
      const short = turned ? (await wd('GET', `${s}/window/rect`)) : null;
      log('keyboard frame', JSON.stringify(frame), 'window', JSON.stringify(short));
      for (const letter of text) {
        const keys = await find(`type == 'XCUIElementTypeKey' AND (name ==[c] '${letter}' OR label ==[c] '${letter}')`);
        if (!keys.length) {
          writeFileSync(`${out}/no-key-${letter}.xml`, await wd('GET', `${s}/source`));
          const active = await wd('GET', `${s}/element/active`);
          await wd('POST', `${s}/element/${idOf(active)}/value`, { text: letter });
          how.push(`${letter}: no key found, typed by XCUITest`);
          continue;
        }
        const r = await wd('GET', `${s}/element/${keys[0]}/rect`);
        const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
        const [x, y] = turned ? [cy, Math.min(short.width, short.height) - cx] : [cx, cy];
        await execute('mobile: tap', [{ x, y }]);
        how.push(`${letter}: key touched at ${Math.round(x)},${Math.round(y)}`);
        await sleep(250);
      }
      log('typed', how.join('; '));
      return how.join('; ');
    }),
    // The first keyboard of a new Simulator can come with an explanation over its keys.
    dismissTips: async (log) => {
      if (tipsSeen) return;
      tipsSeen = true;
      await inNative(async () => {
        const buttons = await find("type == 'XCUIElementTypeButton' AND name ==[c] 'continue'");
        log(`keyboard tips: ${buttons.length}`);
        if (buttons.length) {
          sh('xcrun', ['simctl', 'io', sim.udid, 'screenshot', `${out}/00-keyboard-tip.png`]);
          await wd('POST', `${s}/element/${buttons[0]}/click`, {});
          await sleep(1200);
        }
      }).catch((error) => log(`keyboard tips: ${error.message.slice(0, 200)}`));
    },
    lowerKeyboard: async (log, otherwise) => {
      const done = await inNative(async () => {
        const buttons = await find("type == 'XCUIElementTypeButton' AND visible == 1 AND (name ==[c] 'done' OR label ==[c] 'done')");
        if (!buttons.length) return false;
        const r = await wd('GET', `${s}/element/${buttons[0]}/rect`);
        const w = await wd('GET', `${s}/window/rect`);
        const short = Math.min(w.width, w.height);
        const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
        const turned = w.width > w.height && cy > short;
        await execute('mobile: tap', [turned ? { x: cy, y: short - cx } : { x: cx, y: cy }]);
        return true;
      }).catch((error) => { log(`Done: ${error.message.slice(0, 200)}`); return false; });
      await sleep(1500);
      if (done) return 'Done above the keyboard';
      await otherwise();
      return 'touch on the title';
    },
    landscapeGuess: async (m, log) => {
      try {
        const rects = await inNative(async () => {
          const all = [];
          for (const id of await find("type IN {'XCUIElementTypeSearchField', 'XCUIElementTypeTextField'}")) all.push(await wd('GET', `${s}/element/${id}/rect`));
          return all;
        });
        log('native text fields', JSON.stringify(rects), 'search', JSON.stringify(m.search));
        const best = rects.filter((r) => Math.abs(r.width - m.search.width) < 90).sort((a, c) => Math.abs(a.width - m.search.width) - Math.abs(c.width - m.search.width))[0];
        if (best) return { ox: best.x + best.width / 2 - (m.search.left + m.search.right) / 2, oy: best.y + best.height / 2 - (m.search.top + m.search.bottom) / 2 + m.vv.top };
      } catch (error) { log(`landscape guess: ${error.message.slice(0, 200)}`); }
      return { ox: (Math.max(m.screenW, m.screenH) - m.innerWidth) / 2, oy: 0 };
    },
    close: async () => { try { await wd('DELETE', s); } finally { server.kill(); } }
  };
}

const settle = async (b) => {
  let last;
  for (let i = 0; i < 20; i++) {
    await sleep(600);
    const state = await b.evaluate(STATE);
    if (last && state.scrollTop === last.scrollTop && state.headerHeight === last.headerHeight) return state;
    last = state;
  }
  return last;
};

// Swipes towards the target; scrolls by script only when the gesture does not move the scroller, and says so.
async function scrollTo(b, where) {
  const goal = (st) => (where === 'top' ? 0 : where === 'end' ? st.scrollMax : Math.round(st.scrollMax / 2));
  let state = await settle(b);
  let stuck = 0, swipes = 0, method = b.swipeMethod, error;
  while (swipes < 25 && stuck < 2 && Math.abs(goal(state) - state.scrollTop) > (where === 'middle' ? 60 : 1)) {
    const delta = goal(state) - state.scrollTop;
    try { await b.swipe(Math.abs(delta) < 40 ? Math.sign(delta) * 40 : delta); } catch (e) { error = e.message; break; }
    swipes++;
    const next = await settle(b);
    stuck = next.scrollTop === state.scrollTop ? stuck + 1 : 0;
    state = next;
  }
  if (Math.abs(goal(state) - state.scrollTop) > (where === 'middle' ? 60 : 1)) {
    method = `script (swipe did not get there${error ? `: ${error.slice(0, 200)}` : ''})`;
    await b.evaluate(`(document.querySelector('[data-object-page-scroller]').scrollTop = ${goal(state)})`);
    state = await settle(b);
  }
  return { ...state, method: swipes || method !== b.swipeMethod ? method : 'none needed', swipes };
}

const result = { device, url, stops: [], notes: [] };
let browser;
try {
  browser = await (device.startsWith('iphone') ? ios() : android());
  Object.assign(result, browser.info);
  const READY = isPicker ? `({ h1: !!document.querySelector('h1'), scroller: !!document.querySelector('[data-testid=carrier]') })` : STATE;
  let state;
  for (let i = 0; i < 90; i++) {
    state = await browser.evaluate(READY).catch((e) => ({ error: e.message }));
    if (state.h1 && state.scroller) break;
    await sleep(2000);
  }
  if (!state.h1 || !state.scroller) {
    await browser.screenshot(`${out}/failure.png`);
    throw new Error(`page did not load: ${JSON.stringify(state)}`);
  }
  await sleep(4000);
  result.userAgent = await browser.evaluate('navigator.userAgent');
  result.safariVersion = (result.userAgent.match(/Version\/([\d.]+)/) || [])[1];
  result.fullVersion = await browser.evaluate(`navigator.userAgentData ? navigator.userAgentData.getHighEntropyValues(['uaFullVersion']).then((v) => v.uaFullVersion) : null`).catch(() => null);
  result.screen = await browser.evaluate('({ width: screen.width, height: screen.height, devicePixelRatio })');

  if (isPicker) {
    await ({ jump: runJump, repeat: runRepeat }[process.env.SCENARIO] ?? runPicker)(browser, { out, device, url, result });
  } else {
  const stop = async (name, data) => {
    await browser.screenshot(`${out}/${name}.png`);
    result.stops.push({ stop: name, ...data });
  };
  await stop('1-top', { ...(await settle(browser)), method: 'load' });
  await stop('2-middle', await scrollTo(browser, 'middle'));
  await stop('3-end', await scrollTo(browser, 'end'));
  await stop('4-back-top', await scrollTo(browser, 'top'));

  try {
    await browser.rotate();
    await sleep(4000);
    const state = await settle(browser);
    if (state.innerWidth <= state.innerHeight) throw new Error('the viewport did not turn');
    await stop('5-landscape-top', { ...state, method: 'rotation' });
    await stop('6-landscape-middle', await scrollTo(browser, 'middle'));
    await stop('7-landscape-end', await scrollTo(browser, 'end'));
  } catch (error) {
    result.notes.push(`landscape skipped: ${error.message.slice(0, 300)}`);
  }
  }
} catch (error) {
  result.error = error.stack;
  process.exitCode = 1;
} finally {
  writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2));
  if (isPicker && result.steps) {
    await browser.close().catch(() => {});
    process.exit(process.exitCode ?? 0);
  }
  const rows = [
    `### ${device}: ${result.browser ?? '?'}, ${result.os ?? '?'}, ${result.device ?? '?'}`,
    `UA: ${result.userAgent}${result.fullVersion ? ` (full version ${result.fullVersion})` : ''}`,
    '',
    '| stop | viewport | visual h | condensed | pinned | header h | offset | scrollTop/max | can down/up | window y | method |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...result.stops.map((s) => `| ${s.stop} | ${s.innerWidth}x${s.innerHeight} | ${s.visualViewportHeight} | ${s.condensed} | ${s.pinned} | ${s.headerHeight} | ${s.stickyOffset} | ${s.scrollTop}/${s.scrollMax} | ${s.canScrollDown}/${s.canScrollUp} | ${s.windowScrollY} | ${s.method} (${s.swipes ?? 0}) |`),
    '',
    ...result.notes,
    result.error ?? ''
  ].join('\n');
  console.log(rows);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${rows}\n`);
  await browser?.close().catch(() => {});
  process.exit(process.exitCode ?? 0);
}
