// `scripts/heavy.sh`: the heavy steps of the agents queue on the machine, by class (e2e: 1 slot, build: 2 slots),
// behind lock files shared by every project, and start only with room on the machine (CPU pressure and load).
// Ported from the reference implementation's tests; the load and the pressure are faked through the environment
// overrides, so the outcome never depends on the real load of the machine.
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { groupAlive, killGroup, parseStat, trackProcessGroups } from './process-groups.mjs';

const script = join(import.meta.dirname, 'heavy.sh');

const created = [];

// Every detached process group this file starts (heavy.sh, its command, a `flock` it waits in, a process the command
// left behind) is recorded here and gets SIGKILL when the runner of this file gets SIGINT or SIGTERM, when it exits,
// and in the `afterAll` below: an interrupted run leaves no group behind, holding a slot.
const groups = trackProcessGroups();

function lockDir() {
  const dir = mkdtempSync(join(tmpdir(), 'heavy-'));
  created.push(dir);
  return dir;
}

afterAll(() => {
  groups.close();
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

function env(dir, extra = {}) {
  const base = {
    ...process.env,
    HEAVY_LOCK_DIR: dir,
    HEAVY_MAX_LOAD: '100000',
    HEAVY_MAX_CPU_PRESSURE: '1000',
    HEAVY_POLL_SECONDS: '0.05',
    // Never the real /mnt/c: the free space of the machine must not decide these tests.
    HEAVY_WSL_FILE: join(dir, 'not-wsl'),
    HEAVY_DISK_PATH: dir,
  };
  delete base['HEAVY_LOCK_HELD'];
  return { ...base, ...extra };
}

/** The state letter in /proc/<pid>/stat (R, S, Z, ...), or null when the pid is gone (same reading as the mutation-probe tests). */
function procState(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
  } catch {
    return null;
  }
}

/** Dead means gone or a zombie (state Z): `kill -0` succeeds on a zombie, so it cannot tell. Bounded by `limitMs`. */
async function deadWithin(pid, limitMs) {
  const started = Date.now();
  for (;;) {
    const state = procState(pid);
    if (state === null || state === 'Z') return true;
    if (Date.now() - started > limitMs) return false;
    await new Promise((done) => setTimeout(done, 10));
  }
}

/** Polls `condition` every 10 ms; past `limitMs` it throws an error that names `what` was awaited. */
async function waitUntil(condition, limitMs, what) {
  const deadline = Date.now() + limitMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`waited ${limitMs} ms for ${what}`);
    await new Promise((done) => setTimeout(done, 10));
  }
}

/** True while another process holds the lock on `file`: a non-blocking `flock` on it reports a conflict (exit 99). */
const lockHeld = (file) => spawnSync('flock', ['-n', '-E', '99', file, 'true']).status === 99;

/**
 * How long one run of heavy.sh may last in these tests; past it `startHeavy` kills the group and fails the test with an
 * error naming what the run awaited. The figures, recomputed from the constants of this file:
 * - The longest run of a green test is a give-up after HEAVY_WAIT_MAX_SECONDS=1: bash counts whole seconds, so up to
 *   1 s of waiting, plus the start of bash and the HEAVY_POLL_SECONDS=0.05 polls; under 2 s.
 * - The longest run of a failing test comes from a regression that queues the steps of class build one at a time: the
 *   third `pairedStep` waits for the first, which holds its slot for `limitSeconds` = 3 s in vain, then for the 0.4 s of
 *   the second, then runs its own 0.4 s: 3.8 s plus the start of each bash. 4000 ms leaves 0.2 s over it, and none on
 *   a loaded machine (4.1 s measured at a load average of 16): that run is then cut here, and the test fails with this
 *   error instead of a `timeout-` line, a failure either way. The regression of class slots shared between e2e and build
 *   gives 3 s in vain plus 0.4 s, 3.4 s plus the starts.
 * - 4000 ms is below the timeout of every test that calls heavy.sh: the 5 s default of Vitest (vitest.config.mjs keeps
 *   it), the 10 s of the SIGTERM/SIGINT test and the 20 s of the clean-up tests that run heavy.sh. So the first run of a test that hangs is reported by this error; in a
 *   test that runs heavy.sh more than once, earlier runs use part of the test timeout, and a later run that hangs may
 *   reach the test timeout first: the test still fails, with the timeout message of Vitest.
 */
const HEAVY_LIMIT_MS = 4000;

/**
 * Starts heavy.sh with `args` in its own process group. heavy.sh is not trusted to end by itself (a slot lock taken
 * blocking, a give-up that never comes): past `limitMs` the whole group (heavy.sh, its command, a `flock` it waits in)
 * gets SIGKILL and `done` rejects with an error naming `awaited`, so a test fails within its timeout instead of hanging.
 * An asynchronous run, not `spawnSync`: a blocked event loop stops this deadline and the test timeout alike, and
 * `spawnSync` returns only once every process holding its output pipes has ended (a `flock` left waiting would keep
 * them open). `done` resolves with { status, signal, stdout, stderr } once heavy.sh and its output have ended.
 * `scriptFile` runs another copy of the script (a FIFO the test feeds), `script` by default.
 */
function startHeavy(args, { env: environment, awaited, input, limitMs = HEAVY_LIMIT_MS, scriptFile = script }) {
  const child = spawn('bash', [scriptFile, ...args], { env: environment, detached: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  groups.add(child);
  const output = { stdout: '', stderr: '' };
  child.stdout.setEncoding('utf8').on('data', (chunk) => (output.stdout += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk) => (output.stderr += chunk));
  if (input !== undefined) child.stdin.end(input);
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      killGroup(child.pid, 'SIGKILL');
      reject(new Error(`heavy.sh did not exit within ${limitMs} ms; awaited: ${awaited}. Its process group was killed; stderr so far: ${JSON.stringify(output.stderr)}`));
    }, limitMs);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, ...output });
    });
  });
  return { child, output, done };
}

/** Runs heavy.sh to its end, bounded as `startHeavy` describes. */
const heavy = (args, options) => startHeavy(args, options).done;

/** A step that writes its start and end in `log`, 0.4 s apart. */
const step = (log, name) => ['bash', '-c', `echo start-${name} >> ${log}; sleep 0.4; echo end-${name} >> ${log}`];

/**
 * A step that writes its start in `log`, then keeps its slot until `starts` steps have written theirs: the steps that
 * must run together are awaited, not assumed to start inside a fixed window. Then 0.4 s more (the window in which a
 * step that should have waited would show up too) and its end. If the others have not started within `limitSeconds`
 * it writes `timeout-<name>` with what it awaited and exits 1: the queue made it run alone.
 */
const pairedStep = (log, name, starts, limitSeconds = 3) => [
  'bash',
  '-c',
  `echo start-${name} >> ${log}
  if ! timeout ${limitSeconds} bash -c 'until [ "$(grep -c "^start-" ${log})" -ge ${starts} ]; do sleep 0.02; done'; then
    echo "timeout-${name}: waited ${limitSeconds}s for ${starts} steps to start while it held its slot" >> ${log}
    exit 1
  fi
  sleep 0.4
  echo end-${name} >> ${log}`,
];

describe('scripts/heavy.sh', () => {
  test('class e2e (the default): two steps started together run one after the other, never overlapping', async () => {
    const dir = lockDir();
    const log = join(dir, 'log');
    const awaited = 'two e2e steps of 0.4 s to run one after the other';
    const results = await Promise.all([heavy(step(log, 'a'), { env: env(dir), awaited }), heavy(['--class', 'e2e', ...step(log, 'b')], { env: env(dir), awaited })]);
    expect(results.map((result) => result.status)).toEqual([0, 0]);
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]?.replace('start-', 'end-')).toBe(lines[1]);
    expect(lines[2]?.replace('start-', 'end-')).toBe(lines[3]);
  });

  test('class build: two steps run together, a third waits for one of them', async () => {
    const dir = lockDir();
    const log = join(dir, 'log');
    // Each step keeps its slot until two steps have started, so the first two run together however slowly the second
    // one starts on a loaded machine; the third can start only after one of them ends.
    const results = await Promise.all(
      ['a', 'b', 'c'].map((name) => heavy(['--class', 'build', ...pairedStep(log, name, 2)], { env: env(dir), awaited: `build step ${name} (two at a time, each paired with another)` })),
    );
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    expect(lines.filter((line) => line.startsWith('timeout-')), 'no step of class build was left to run alone').toEqual([]);
    expect(results.map((result) => result.status)).toEqual([0, 0, 0]);
    // Two starts first (two slots), then an end before the third start.
    expect(lines.slice(0, 2).every((line) => line.startsWith('start-'))).toBe(true);
    expect(lines[2]).toMatch(/^end-/);
    expect(lines.filter((line) => line.startsWith('start-'))).toHaveLength(3);
  });

  test.each([
    { first: 'build', second: 'e2e' },
    { first: 'e2e', second: 'build' },
  ])('the classes do not share slots: a step of class $second is not queued behind a running one of class $first', async ({ first, second }) => {
    const dir = lockDir();
    const log = join(dir, 'log');
    const startedStep = (name) => existsSync(log) && readFileSync(log, 'utf8').includes(`start-${name}\n`);
    // A fixed order, tested both ways: the first step holds its slot (its start is awaited) before the second one is
    // started, so a slot the classes shared would always be the one the first step holds. Each step keeps its slot until
    // the other has started: a second step queued behind the first makes the first wait in vain and write `timeout-...`.
    const firstRun = heavy(['--class', first, ...pairedStep(log, first, 2)], { env: env(dir), awaited: `the ${first} step to end once the ${second} step had started` });
    firstRun.catch(() => {}); // awaited below; handled here too in case the wait for its start throws first
    await waitUntil(() => startedStep(first), 2000, `the ${first} step to start (start-${first} in ${log})`);
    const secondRun = heavy(['--class', second, ...pairedStep(log, second, 2)], { env: env(dir), awaited: `the ${second} step to run while the ${first} step held its slot` });
    const results = await Promise.all([firstRun, secondRun]);
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    expect(lines.filter((line) => line.startsWith('timeout-')), `the ${first} and the ${second} step held their slots at the same time`).toEqual([]);
    expect(results.map((result) => result.status)).toEqual([0, 0]);
    expect(lines.slice(0, 2)).toEqual([`start-${first}`, `start-${second}`]);
  });

  test('a heavy.sh inside a heavy step runs at once instead of waiting for the slot of its parent', async () => {
    const dir = lockDir();
    const inner = `bash ${script} --class e2e true`;
    const result = await heavy(['--class', 'e2e', 'bash', '-c', inner], {
      env: env(dir, { HEAVY_WAIT_MAX_SECONDS: '1' }),
      awaited: 'a heavy.sh inside the step of another one to run at once',
    });
    expect(result.status).toBe(0);
  });

  test('exits with the exit code of the command', async () => {
    const result = await heavy(['bash', '-c', 'exit 3'], { env: env(lockDir()), awaited: 'a step that exits 3' });
    expect(result.status).toBe(3);
  });

  test.each([
    { args: [], message: 'missing command' },
    { args: ['--class'], message: 'missing class' },
    { args: ['--class', 'fast', 'true'], message: "unknown class 'fast'" },
  ])('usage error 64 ($message), nothing run', async ({ args, message }) => {
    const result = await heavy(args, { env: env(lockDir()), awaited: `the usage error (${message})` });
    expect(result.status).toBe(64);
    expect(result.stderr).toContain(message);
  });

  test('a load above the limit: it waits, then gives up with 75 and does not run the step', async () => {
    const dir = lockDir();
    const marker = join(dir, 'ran');
    const result = await heavy(['touch', marker], {
      env: env(dir, { HEAVY_MAX_LOAD: '-1', HEAVY_WAIT_MAX_SECONDS: '1' }),
      awaited: 'the give-up (75) after HEAVY_WAIT_MAX_SECONDS=1 with a load above the limit',
    });
    expect(result.status).toBe(75);
    expect(result.stderr).toContain('did NOT run');
    expect(existsSync(marker)).toBe(false);
  });

  describe('room on the machine (CPU pressure and load relative to the cores)', () => {
    const cores = Number(spawnSync('nproc', { encoding: 'utf8' }).stdout.trim());

    /** A lock directory with a fake load and pressure, and the environment that points heavy.sh at them. */
    function fakeMachine(load, pressure, extra = {}) {
      const dir = lockDir();
      writeFileSync(join(dir, 'loadavg'), `${load} 1.00 1.00 1/100 12345\n`);
      const files = { HEAVY_LOADAVG_FILE: join(dir, 'loadavg'), HEAVY_PRESSURE_FILE: join(dir, 'pressure') };
      if (pressure !== null) {
        writeFileSync(join(dir, 'pressure'), `some avg10=${pressure} avg60=1.00 avg300=1.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n`);
      }
      const base = env(dir, { HEAVY_WAIT_MAX_SECONDS: '1', ...files, ...extra });
      delete base['HEAVY_MAX_LOAD'];
      delete base['HEAVY_MAX_CPU_PRESSURE'];
      return { dir, env: { ...base, ...extra } };
    }

    /** Runs `touch` under a fake load and pressure; the exit code and whether the step ran. */
    async function withMachine(load, pressure, extra = {}) {
      const machine = fakeMachine(load, pressure, extra);
      const marker = join(machine.dir, 'ran');
      const result = await heavy(['touch', marker], {
        env: machine.env,
        awaited: `the step to run, or the give-up (75) after HEAVY_WAIT_MAX_SECONDS=1 (load ${load}, pressure ${pressure})`,
      });
      return { status: result.status, ran: existsSync(marker), stderr: result.stderr };
    }

    test('the default limit of the load is the number of cores', async () => {
      expect(await withMachine(String(cores - 0.5), '5.00')).toMatchObject({ status: 0, ran: true });
      expect(await withMachine(String(cores), '5.00')).toMatchObject({ status: 0, ran: true });
      expect(await withMachine(String(cores + 0.5), '5.00')).toMatchObject({ status: 75, ran: false });
    });

    test('the default limit of the CPU pressure is 40%, strictly below', async () => {
      expect(await withMachine('0.50', '39.99')).toMatchObject({ status: 0, ran: true });
      expect(await withMachine('0.50', '40.00')).toMatchObject({ status: 75, ran: false });
      expect(await withMachine('0.50', '85.00')).toMatchObject({ status: 75, ran: false });
    });

    test('the limits can be changed without touching the script', async () => {
      expect(await withMachine('0.50', '60.00', { HEAVY_MAX_CPU_PRESSURE: '70' })).toMatchObject({ status: 0, ran: true });
      expect(await withMachine(String(cores + 2), '5.00', { HEAVY_MAX_LOAD: String(cores + 3) })).toMatchObject({ status: 0, ran: true });
    });

    test('load and pressure are compared as numbers, not as text', async () => {
      // As text "8.10" > "10" and "10.5" < "6": a text comparison gets both wrong.
      expect(await withMachine('8.10', '5.00', { HEAVY_MAX_LOAD: '10' })).toMatchObject({ status: 0, ran: true });
      expect(await withMachine('10.5', '5.00', { HEAVY_MAX_LOAD: '6' })).toMatchObject({ status: 75, ran: false });
      // As text "9.50" > "40" and "100.00" < "40".
      expect(await withMachine('0.50', '9.50')).toMatchObject({ status: 0, ran: true });
      expect(await withMachine('0.50', '100.00')).toMatchObject({ status: 75, ran: false });
    });

    test('without a pressure file only the load counts', async () => {
      expect(await withMachine('0.50', null)).toMatchObject({ status: 0, ran: true });
      expect(await withMachine(String(cores + 1), null)).toMatchObject({ status: 75, ran: false });
    });

    test('the message says the load, the pressure and the limits', async () => {
      // The waiting message comes on the first check of the machine; with a 1 s give-up a slow start under load could
      // reach the give-up first (bash counts whole seconds), so heavy.sh waits for long here and the test awaits the
      // message itself, then stops it. Nothing runs: the pressure stays above the limit.
      const machine = fakeMachine('0.50', '85.00', { HEAVY_WAIT_MAX_SECONDS: '60' });
      const marker = join(machine.dir, 'ran');
      const waiting = startHeavy(['touch', marker], { env: machine.env, awaited: 'the "no room yet" message, then the stop sent by the test' });
      waiting.done.catch(() => {}); // awaited in `finally`; handled here too in case the wait for the message throws first
      try {
        await waitUntil(() => waiting.output.stderr.includes('no room yet'), 3000, 'the "no room yet" message of heavy.sh');
        expect(waiting.output.stderr).toContain('pressure 85.00%');
        expect(waiting.output.stderr).toContain('limits: load ' + String(cores) + ', pressure 40%');
        expect(existsSync(marker)).toBe(false);
      } finally {
        killGroup(waiting.child.pid, 'SIGKILL');
        await waiting.done;
      }
    });
  });

  test('the only e2e slot taken by another project: it gives up with 75 after the wait', async () => {
    const dir = lockDir();
    const lock = join(dir, 'e2e.1.lock');
    // Another process (as another project would) holds the slot until the test closes its standard input: `cat` inherits
    // the locked descriptor from `flock` and keeps it until the end of the test, not for a fixed time. `timeout 15` only
    // bounds its life if the test process dies before its `finally`.
    const holder = spawn('flock', [lock, 'timeout', '15', 'cat'], { stdio: ['pipe', 'ignore', 'ignore'] });
    holder.stdin.on('error', () => {}); // a holder that failed to start has no reader on its standard input
    // `error` too: a holder that could not be started never emits `exit`, and the `finally` must not wait for it.
    const released = new Promise((resolve) => {
      holder.once('exit', resolve);
      holder.once('error', resolve);
    });
    try {
      // The slot is taken once a non-blocking lock on the same file conflicts: awaited, not assumed after a fixed sleep.
      await waitUntil(() => lockHeld(lock), 2000, `the other process to hold ${lock}`);
      const result = await heavy(['true'], {
        env: env(dir, { HEAVY_WAIT_MAX_SECONDS: '1' }),
        awaited: `the give-up (75) after HEAVY_WAIT_MAX_SECONDS=1 while another process held ${lock}`,
      });
      expect(lockHeld(lock), `the other process still held ${lock} while heavy.sh waited`).toBe(true);
      expect(result.status).toBe(75);
      expect(result.stderr).toContain('slot');
    } finally {
      holder.stdin.end();
      await released;
    }
  });

  test('a lock file it cannot open (made by another user): 75, nothing run', async () => {
    const dir = lockDir();
    const marker = join(dir, 'ran');
    writeFileSync(join(dir, 'e2e.1.lock'), '');
    chmodSync(join(dir, 'e2e.1.lock'), 0o000);
    try {
      const result = await heavy(['touch', marker], { env: env(dir), awaited: 'the give-up (75) on a lock file it cannot open' });
      expect(result.status).toBe(75);
      expect(result.stderr).toContain('did NOT run');
      expect(existsSync(marker)).toBe(false);
    } finally {
      chmodSync(join(dir, 'e2e.1.lock'), 0o600);
    }
  });

  test('a recipe that cleans up after the tests keeps the exit code of the tests, not the one of the cleanup', async () => {
    const recipe = async (body) => (await heavy(['bash', '-c', body], { env: env(lockDir()), awaited: `the recipe ${body}` })).status;
    // start && tests; rc=$?; stop; exit $rc
    expect(await recipe('true && false; rc=$?; true; exit $rc')).toBe(1);
    expect(await recipe('false && true; rc=$?; true; exit $rc')).toBe(1);
    expect(await recipe('true && true; rc=$?; true; exit $rc')).toBe(0);
  });

  test('a lock directory it cannot use: 75, nothing run', async () => {
    const dir = lockDir();
    const marker = join(dir, 'ran');
    const result = await heavy(['touch', marker], { env: env('/proc/heavy-steps'), awaited: 'the give-up (75) on a lock directory it cannot use' });
    expect(result.status).toBe(75);
    expect(existsSync(marker)).toBe(false);
  });

  test('the standard input reaches the command', async () => {
    const result = await heavy(['cat'], { env: env(lockDir()), input: 'from stdin\n', awaited: 'a step that copies its standard input' });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('from stdin\n');
  });

  test.each(['SIGTERM', 'SIGINT'])(
    '%s sent to heavy.sh alone ends the command too and frees the slot',
    async (signal) => {
      const dir = lockDir();
      const pidFile = join(dir, 'child.pid');
      // In its own group too, so the clean-up of the file ends the command if the run stops before the signal is sent;
      // `child.kill` still signals heavy.sh alone.
      const child = spawn('bash', [script, 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`], { env: env(dir), detached: true, stdio: 'ignore' });
      groups.add(child);
      const exited = new Promise((resolve) => child.once('exit', () => resolve()));
      // Same 2 s the loop always had (100 x 20 ms), now a deadline on the clock. The shell creates the file before it
      // writes the pid, so an existing file may still be empty: poll until it holds a pid, and name the file on expiry.
      const pidDeadline = Date.now() + 2000;
      let commandPid = 0;
      while (!(commandPid > 1)) {
        if (Date.now() > pidDeadline) throw new Error(`the command never wrote a pid to ${pidFile}`);
        await new Promise((r) => setTimeout(r, 20));
        commandPid = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8').trim()) : 0;
      }
      expect(commandPid).toBeGreaterThan(1);
      child.kill(signal);
      await exited;
      // When the forwarding works the command is already gone (reaped) before heavy.sh exits; a zombie (Z) counts as dead
      // (`kill -0` cannot tell it). 5 s replaces the fixed 200 ms sleep: it ends as soon as the process is dead, inside the 10 s test timeout.
      expect(await deadWithin(commandPid, 5000)).toBe(true);
      const next = await heavy(['true'], { env: env(dir, { HEAVY_WAIT_MAX_SECONDS: '1' }), awaited: 'the next step to take the freed slot' });
      expect(next.status).toBe(0);
    },
    10_000,
  );

  describe('a signal after the command has started, before heavy.sh has stored its pid', () => {
    // The window is reached on purpose, never by timing. In the first two groups heavy.sh runs traced (xtrace) with a
    // PS4 that calls a hook before every line it traces; on the line `child=$!` the hook waits for the command, then
    // signals heavy.sh. bash runs a trap only between commands, so that trap runs once `child` is set. The third group
    // reaches the trap with `child` still empty: heavy.sh reads its script from a FIFO the test feeds, stops after the
    // launch line, waiting for the next one, and the signal comes before the test writes the rest.

    /** Each wait inside the hook (the pid of the command, then its end), and the wait for the command in the FIFO test. */
    const HOOK_WAIT_MS = 3000;
    /** From the start of heavy.sh to the hook on `child=$!` (or to the pid of the command, in the FIFO test). */
    const HOOK_FIRE_MS = 5000;
    /** One run of heavy.sh: the hook fires, then waits twice at most, plus the start of bash. */
    const RUN_LIMIT_MS = HOOK_FIRE_MS + 2 * HOOK_WAIT_MS + 1000;
    /** The run, the run that checks the slot (HEAVY_LIMIT_MS) and a wait for the command: 20 s. */
    const TEST_TIMEOUT_MS = RUN_LIMIT_MS + HEAVY_LIMIT_MS + HOOK_WAIT_MS + 1000;

    /** The command runs without the trace options of heavy.sh: it never traces itself nor calls the hook. */
    const untraced = ['env', '-u', 'SHELLOPTS', '-u', 'PS4'];

    /** The 1-based number of the line `child=$!` of heavy.sh, read from the script: exactly one line is it. */
    function pidLine() {
      const lines = readFileSync(script, 'utf8').split('\n');
      const found = lines.flatMap((line, index) => (line === 'child=$!' ? [index + 1] : []));
      expect(found, 'the lines of scripts/heavy.sh that are `child=$!`').toHaveLength(1);
      return found[0];
    }

    /** The pid written to `file`, or 0 while there is none. */
    const readPid = (file) => (existsSync(file) ? Number(readFileSync(file, 'utf8').trim()) || 0 : 0);

    /** `{ status, signal }` of the exit of heavy.sh (the deadline SIGKILL of `startHeavy` included). */
    const exitOf = (child) => new Promise((resolve) => child.once('exit', (status, signal) => resolve({ status, signal })));

    /**
     * Writes the PS4 hook. It does nothing on any line but `line`. There it writes `fired` to `log` (`again` on a later
     * call, which must not happen), waits for a pid in `pidFile`, with `afterEnd` waits until the command is reaped
     * (`/proc/<pid>` absent: a zombie keeps it, and `kill` succeeds on a zombie), then sends `signal` to heavy.sh and
     * writes `sent`. A wait that expires writes what it awaited instead, and no signal is sent.
     */
    function writeHook(dir, { line, pidFile, log, signal, afterEnd }) {
      const hook = join(dir, 'ps4-hook.sh');
      const waitFor = (condition, what) => [
        `deadline=$(( $(now) + ${HOOK_WAIT_MS * 1000} ))`,
        `until ${condition}; do`,
        `  [ "$(now)" -lt "$deadline" ] || { echo "the hook waited ${HOOK_WAIT_MS} ms for ${what}" >> ${log}; exit 0; }`,
        '  sleep 0.01',
        'done',
      ];
      const body = [
        '# Called by the PS4 of heavy.sh before each line it traces: $1 = the pid of heavy.sh, $2 = the line number.',
        `[ "$2" = ${line} ] || exit 0`,
        `if [ -e ${log} ]; then echo again >> ${log}; exit 0; fi`,
        `echo fired > ${log}`,
        'now() { echo "${EPOCHREALTIME//[!0-9]/}"; }', // microseconds
        ...waitFor(`[ -s ${pidFile} ]`, `a pid in ${pidFile}`),
        ...(afterEnd ? [`pid=$(cat ${pidFile})`, ...waitFor('[ ! -e "/proc/$pid" ]', 'the command to be reaped')] : []),
        `kill -s ${signal.slice(3)} "$1"`,
        `echo sent >> ${log}`,
      ];
      writeFileSync(hook, `${body.join('\n')}\n`);
      return hook;
    }

    /** heavy.sh traced, with the hook called before each line; `$$` in PS4 is the pid of heavy.sh. */
    const traced = (dir, hook) => env(dir, { SHELLOPTS: 'xtrace', PS4: `$(env -u SHELLOPTS -u PS4 bash ${hook} "$$" "$LINENO")+ ` });

    test.each(['SIGTERM', 'SIGINT'])(
      '%s while the command runs: the command ends, heavy.sh exits by itself and the slot is free',
      async (signal) => {
        const dir = lockDir();
        const line = pidLine();
        const pidFile = join(dir, 'command.pid');
        const log = join(dir, 'hook.log');
        const commandOut = join(dir, 'command.out');
        const hook = writeHook(dir, { line, pidFile, log, signal, afterEnd: false });
        // The command reports the trace options in its own environment, all its output in a file of its own.
        const body = `exec >> ${commandOut} 2>&1; echo "SHELLOPTS=$(printenv SHELLOPTS || echo unset)"; echo "PS4=$(printenv PS4 || echo unset)"; echo $$ > ${pidFile}; exec sleep 30`;
        const run = startHeavy([...untraced, 'bash', '-c', body], { env: traced(dir, hook), awaited: `the ${signal} sent by the hook on line ${line}`, limitMs: RUN_LIMIT_MS });
        run.done.catch(() => {}); // awaited below; handled here too in case a wait throws first
        const ended = exitOf(run.child);
        try {
          await waitUntil(() => existsSync(log), HOOK_FIRE_MS, `the PS4 hook to fire on line ${line} of heavy.sh (child=$!)`);
          const end = await ended;
          const hookLog = readFileSync(log, 'utf8');
          const commandPid = readPid(pidFile);
          expect(commandPid, `the pid of the command (hook log: ${JSON.stringify(hookLog)})`).toBeGreaterThan(1);
          // Read as soon as heavy.sh has exited, before any clean-up: heavy.sh waited for the command, so it is gone.
          expect(procState(commandPid) ?? 'gone', `the command ${commandPid} when heavy.sh had exited`).toMatch(/^(gone|Z)$/);
          // An exit code, not the signal: neither the signal nor the SIGKILL of the deadline ended heavy.sh.
          expect(end, `the exit of heavy.sh (hook log: ${JSON.stringify(hookLog)})`).toEqual({ status: 143, signal: null });
          expect(hookLog, 'the hook fired once, and sent the signal').toBe('fired\nsent\n');
          expect(readFileSync(commandOut, 'utf8'), 'the command ran untraced: no trace option in its environment, no trace line').toBe('SHELLOPTS=unset\nPS4=unset\n');
          await run.done;
          const next = await heavy(['true'], { env: env(dir, { HEAVY_WAIT_MAX_SECONDS: '1' }), awaited: 'the next step to take the freed slot' });
          expect(next.status).toBe(0);
          expect(groupAlive(run.child.pid), 'a process of the group of heavy.sh is still alive').toBe(false);
        } finally {
          killGroup(run.child.pid, 'SIGKILL');
        }
      },
      TEST_TIMEOUT_MS,
    );

    test.each(['SIGTERM', 'SIGINT'])(
      '%s once the command (exit 7) has ended: heavy.sh keeps the exit code of the command',
      async (signal) => {
        const dir = lockDir();
        const line = pidLine();
        const pidFile = join(dir, 'command.pid');
        const log = join(dir, 'hook.log');
        const hook = writeHook(dir, { line, pidFile, log, signal, afterEnd: true });
        const run = startHeavy([...untraced, 'bash', '-c', `echo $$ > ${pidFile}; exit 7`], {
          env: traced(dir, hook),
          awaited: `the ${signal} sent by the hook on line ${line} once the command had ended`,
          limitMs: RUN_LIMIT_MS,
        });
        run.done.catch(() => {}); // awaited below; handled here too in case a wait throws first
        const ended = exitOf(run.child);
        try {
          await waitUntil(() => existsSync(log), HOOK_FIRE_MS, `the PS4 hook to fire on line ${line} of heavy.sh (child=$!)`);
          const end = await ended;
          await run.done;
          const hookLog = readFileSync(log, 'utf8');
          // The forwarded `kill` finds no process: that failure must not become the exit code of heavy.sh.
          expect(end, `the exit of heavy.sh (hook log: ${JSON.stringify(hookLog)})`).toEqual({ status: 7, signal: null });
          expect(hookLog, 'the hook fired once, and sent the signal after the command was reaped').toBe('fired\nsent\n');
          expect(groupAlive(run.child.pid), 'a process of the group of heavy.sh is still alive').toBe(false);
        } finally {
          killGroup(run.child.pid, 'SIGKILL');
        }
      },
      TEST_TIMEOUT_MS,
    );

    test.each(['SIGTERM', 'SIGINT'])(
      '%s before heavy.sh has read the line that stores the pid (the trap finds no pid): the command ends, the slot is free',
      async (signal) => {
        const dir = lockDir();
        const line = pidLine();
        const pidFile = join(dir, 'command.pid');
        const fifo = join(dir, 'heavy.fifo');
        expect(spawnSync('mkfifo', [fifo]).status, `mkfifo ${fifo}`).toBe(0);
        const lines = readFileSync(script, 'utf8').split('\n');
        // The line that launches the command in the background: the script is cut right after it, so the signal comes
        // after the launch and before every later line (the trap included, were it set after the launch).
        const launches = lines.flatMap((text, index) => (text.includes('"$@"') && text.endsWith(' &') ? [index + 1] : []));
        expect(launches, 'the lines of scripts/heavy.sh that launch the command in the background').toHaveLength(1);
        const launch = launches[0];
        expect(launch, 'the launch comes before `child=$!`').toBeLessThan(line);
        // Read and write: opening never blocks, and bash reads the FIFO (byte by byte, it cannot seek) until it is closed.
        const writer = openSync(fifo, 'r+');
        let open = true;
        const close = () => {
          if (open) closeSync(writer);
          open = false;
        };
        writeSync(writer, `${lines.slice(0, launch).join('\n')}\n`); // everything up to the launch of the command, included
        const run = startHeavy([...untraced, 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`], {
          scriptFile: fifo,
          env: env(dir, { SHELLOPTS: 'xtrace', PS4: '+ ' }),
          awaited: `the ${signal} sent before heavy.sh read line ${launch + 1}`,
          limitMs: RUN_LIMIT_MS,
        });
        run.done.catch(() => {}); // awaited below; handled here too in case a wait throws first
        const ended = exitOf(run.child);
        try {
          await waitUntil(() => readPid(pidFile) > 1, HOOK_FIRE_MS, `a pid in ${pidFile}`);
          const commandPid = readPid(pidFile);
          // Once `kill` returns the signal is pending: heavy.sh handles it before it can read a byte of what follows.
          process.kill(run.child.pid, signal);
          writeSync(writer, lines.slice(launch).join('\n'));
          close();
          expect(await deadWithin(commandPid, HOOK_WAIT_MS), `the command ${commandPid} ended after the signal`).toBe(true);
          const end = await ended;
          const { stderr } = await run.done;
          expect(end, `the exit of heavy.sh (stderr: ${JSON.stringify(stderr.slice(-2000))})`).toEqual({ status: 143, signal: null });
          // The trace proves the path: the trap tested an empty `child` before heavy.sh stored the pid.
          const emptyChild = /^\++ '\[' -z '' '\]'$/m.exec(stderr);
          const stored = new RegExp(`^\\++ child=${commandPid}$`, 'm').exec(stderr);
          expect(emptyChild, 'the trace of the trap with `child` empty').not.toBeNull();
          expect(stored, 'the trace of `child=<pid>`').not.toBeNull();
          expect(emptyChild.index, 'the trap ran before the pid was stored').toBeLessThan(stored.index);
          const next = await heavy(['true'], { env: env(dir, { HEAVY_WAIT_MAX_SECONDS: '1' }), awaited: 'the next step to take the freed slot' });
          expect(next.status).toBe(0);
          expect(groupAlive(run.child.pid), 'a process of the group of heavy.sh is still alive').toBe(false);
        } finally {
          close();
          killGroup(run.child.pid, 'SIGKILL');
        }
      },
      TEST_TIMEOUT_MS,
    );
  });

  test('the command does not inherit the slot: a process it leaves running does not keep the queue closed', async () => {
    const dir = lockDir();
    const pidFile = join(dir, 'left.pid');
    let left = 0;
    try {
      // The first step leaves a background process alive (its output detached, as a daemon's) and ends at once; its pid
      // is read before any assertion, so the `finally` always stops it.
      const first = await heavy(['bash', '-c', `sleep 30 >/dev/null 2>&1 & echo $! > ${pidFile}; disown; exit 0`], {
        env: env(dir),
        awaited: 'a step that leaves a process running to end at once',
      });
      left = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8').trim()) : 0;
      expect(first.status).toBe(0);
      const result = await heavy(['true'], {
        env: env(dir, { HEAVY_WAIT_MAX_SECONDS: '1' }),
        awaited: 'the second step to run, or the give-up (75) after HEAVY_WAIT_MAX_SECONDS=1',
      });
      // Checked after the second step, not assumed from a fixed lifetime: the leftover process was alive the whole time.
      expect(procState(left), `the process left by the first step (pid ${left}) was still running`).not.toBeNull();
      expect(procState(left)).not.toBe('Z');
      expect(result.status).toBe(0);
    } finally {
      if (left > 1) spawnSync('kill', [String(left)]);
    }
  });
});

describe('the clean-up of the process groups this file starts', () => {
  const harness = join(import.meta.dirname, 'fixtures/process-groups-harness.mjs');

  /** Sends SIGKILL to the group led by `pid` without the helper under test, so a broken helper leaves nothing behind. */
  function forceKillGroup(pid) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }

  /** True once no live process is left in the group led by `pid`: `kill -0` on the group fails, or only zombies remain. */
  function groupGone(pid) {
    if (!groupAlive(pid)) return true;
    return readdirSync('/proc')
      .filter((name) => /^\d+$/.test(name))
      .every((name) => {
        try {
          const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
          const [state, , pgrp] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
          return Number(pgrp) !== pid || state === 'Z';
        } catch {
          return true; // ended while the list was read
        }
      });
  }

  /** `promise`, or an error naming `what` once `limitMs` have passed. */
  async function within(promise, limitMs, what) {
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`waited ${limitMs} ms for ${what}`)), limitMs);
    });
    try {
      return await Promise.race([promise, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Reads a pid that a shell writes to `file`; the file may exist before the pid is in it. */
  async function pidIn(file, limitMs) {
    let pid = 0;
    await waitUntil(
      () => {
        pid = existsSync(file) ? Number(readFileSync(file, 'utf8').trim()) : 0;
        return pid > 1;
      },
      limitMs,
      `a pid in ${file}`,
    );
    return pid;
  }

  // The tests below that run heavy.sh or a group of their own wait in bounded steps that add up to more than the 5 s
  // default (here 3000 + 3000 + 1000 ms after a run bounded by HEAVY_LIMIT_MS, at most 11 s; the others say theirs):
  // 20 s, as the stand-in runner tests, lets a wait that expires report what it awaited instead of a bare test timeout.
  const CLEANUP_TIMEOUT_MS = 20_000;

  test('the clean-up sends SIGKILL to the group of a heavy.sh run: heavy.sh and the processes of its command end', async () => {
    const dir = lockDir();
    const pidFile = join(dir, 'command.pid');
    // `; true` keeps the command shell alive next to its `sleep 30`: the group has members besides its leader, so a
    // signal sent to the leader alone would leave them running.
    const run = startHeavy(['bash', '-c', `echo $$ > ${pidFile}; sleep 30; true`], { env: env(dir), awaited: 'the SIGKILL of the clean-up' });
    run.done.catch(() => {}); // awaited below; handled here too in case a wait throws first
    try {
      const commandPid = await pidIn(pidFile, 3000);
      groups.killAll(); // what the SIGINT, SIGTERM and exit handlers and the afterAll of this file call
      await waitUntil(() => groupGone(run.child.pid), 3000, `the process group ${run.child.pid} to be gone`);
      expect(await deadWithin(commandPid, 1000)).toBe(true);
      expect(await run.done).toMatchObject({ signal: 'SIGKILL' });
      // A second clean-up (an afterAll after a signal handler) is harmless and does not signal that group id again.
      const kill = vi.spyOn(process, 'kill');
      try {
        groups.killAll();
        expect(kill.mock.calls.filter(([pid]) => pid === -run.child.pid)).toEqual([]);
      } finally {
        kill.mockRestore();
      }
    } finally {
      forceKillGroup(run.child.pid);
    }
  }, CLEANUP_TIMEOUT_MS);

  // Waits: the run (HEAVY_LIMIT_MS) + 1000 + 3000 ms, at most 8 s.
  test('a group whose leader left a process behind stays recorded until the clean-up kills that process', async () => {
    const dir = lockDir();
    const pidFile = join(dir, 'left.pid');
    let left = 0;
    try {
      const run = startHeavy(['bash', '-c', `sleep 30 >/dev/null 2>&1 & echo $! > ${pidFile}; disown; exit 0`], {
        env: env(dir),
        awaited: 'a step that leaves a process running to end at once',
      });
      expect((await run.done).status).toBe(0); // `close` comes after `exit`: the group was checked when heavy.sh ended
      left = await pidIn(pidFile, 1000);
      expect(procState(left), 'the process left behind still runs once heavy.sh has ended').not.toBeNull();
      groups.killAll();
      expect(await deadWithin(left, 3000)).toBe(true);
      // Killed once, then forgotten: its leader exited long ago, so only the clean-up itself can drop it from the list.
      const kill = vi.spyOn(process, 'kill');
      try {
        groups.killAll();
        expect(kill.mock.calls.filter(([pid]) => pid === -run.child.pid)).toEqual([]);
      } finally {
        kill.mockRestore();
      }
    } finally {
      if (left > 1) spawnSync('kill', ['-KILL', String(left)], { timeout: 5000 });
    }
  }, CLEANUP_TIMEOUT_MS);

  test('a group that ended with its leader is forgotten: the clean-up does not signal its id again', async () => {
    const run = startHeavy(['true'], { env: env(lockDir()), awaited: 'a step that ends at once' });
    expect((await run.done).status).toBe(0);
    const kill = vi.spyOn(process, 'kill');
    try {
      groups.killAll();
      expect(kill.mock.calls.filter(([pid]) => pid === -run.child.pid)).toEqual([]);
    } finally {
      kill.mockRestore();
    }
  });

  /** The signals other than 0 (a probe, not a signal) that `process.kill` was asked to send, as [target, signal]. */
  const signalsSent = (kill) => kill.mock.calls.filter(([, signal]) => signal !== 0);

  /** `parseStat` of the process `pid`, or null when it is gone. */
  function readStat(pid) {
    try {
      return parseStat(readFileSync(`/proc/${pid}/stat`, 'utf8'));
    } catch {
      return null;
    }
  }

  /**
   * Spawns `bash -c <body>` as the leader of its own group, recorded by `tracker`, and waits for the leader to exit.
   * `body` writes the pid of the process it leaves in the group to `pidFile`; that pid is returned with the leader.
   */
  async function leaveMemberBehind(tracker, body, pidFile) {
    const leader = spawn('bash', ['-c', body], { detached: true, stdio: 'ignore' });
    tracker.add(leader); // registered before the wait below: the tracker handles the exit first
    const exited = new Promise((resolve) => leader.once('exit', resolve));
    await within(exited, 3000, 'the leader to exit');
    return { leader, member: await pidIn(pidFile, 1000) };
  }

  // Waits: 3000 + 1000 + 3000 ms, at most 7 s. The leader ends with an exit code, then by a signal (no exit code).
  test.each([
    ['exits', 'exit 0'],
    ['is killed', 'kill -KILL $$'],
  ])('a group whose member left behind ended by other means is forgotten (the leader %s): the clean-up sends no signal to its id', async (_, end) => {
    const tracker = trackProcessGroups();
    const pidFile = join(lockDir(), 'left.pid');
    let member = 0;
    try {
      const started = await leaveMemberBehind(tracker, `sleep 30 >/dev/null 2>&1 & echo $! > ${pidFile}; disown; ${end}`, pidFile);
      member = started.member;
      // The member outlived the leader, so the group was still alive and recorded when the leader exited.
      expect(procState(member), `the member left behind (pid ${member}) still ran after the leader exited`).not.toBeNull();
      process.kill(member, 'SIGKILL'); // ended by something other than the tracker, as the finally of a test does
      await waitUntil(() => procState(member) === null, 3000, `the member ${member} to be reaped`);
      // The group is empty now, so its id is free for the system to give to a new process: it must not be signalled.
      expect(groupAlive(started.leader.pid)).toBe(false);
      const kill = vi.spyOn(process, 'kill');
      try {
        tracker.killAll();
        expect(signalsSent(kill)).toEqual([]);
      } finally {
        kill.mockRestore();
      }
    } finally {
      tracker.close();
      if (member > 1 && procState(member) !== null) spawnSync('kill', ['-KILL', String(member)], { timeout: 5000 });
    }
  }, CLEANUP_TIMEOUT_MS);

  // Waits: 3000 + 1000 + 3000 + 3000 ms, at most 10 s.
  test('a group with two members left behind, the first of them ended by other means: the clean-up kills the second', async () => {
    const tracker = trackProcessGroups();
    const dir = lockDir();
    const firstFile = join(dir, 'first.pid');
    const secondFile = join(dir, 'second.pid');
    let first = 0;
    let second = 0;
    try {
      const body = `sleep 30 >/dev/null 2>&1 & echo $! > ${firstFile}; sleep 31 >/dev/null 2>&1 & echo $! > ${secondFile}; disown -a; exit 0`;
      await leaveMemberBehind(tracker, body, firstFile);
      first = await pidIn(firstFile, 1000);
      second = await pidIn(secondFile, 1000);
      expect(second).not.toBe(first);
      expect(procState(second), `the second member (pid ${second}) still ran after the leader exited`).not.toBeNull();
      process.kill(first, 'SIGKILL'); // the first recorded process ended by something other than the tracker
      await waitUntil(() => procState(first) === null, 3000, `the first member ${first} to be reaped`);
      expect(procState(second), 'the second member still runs').not.toBeNull();
      tracker.killAll();
      expect(await deadWithin(second, 3000)).toBe(true);
    } finally {
      tracker.close();
      for (const pid of [first, second]) if (pid > 1 && procState(pid) !== null) spawnSync('kill', ['-KILL', String(pid)], { timeout: 5000 });
    }
  }, CLEANUP_TIMEOUT_MS);

  // Waits: 3000 + 1000 + 5000 ms, at most 9 s.
  test('a member that moved to a group of its own (setsid) no longer counts for the group it left: no signal to that id', async () => {
    const tracker = trackProcessGroups();
    const pidFile = join(lockDir(), 'moved.pid');
    let member = 0;
    try {
      // The subshell stays in the group for 1 s, long past the exit of the leader, then `setsid` (no fork: the subshell
      // leads no group) moves that same process, same pid and start time, to a new session and group.
      const started = await leaveMemberBehind(tracker, `(sleep 1; exec setsid sleep 30) >/dev/null 2>&1 & echo $! > ${pidFile}; disown; exit 0`, pidFile);
      member = started.member;
      expect(procState(member), `the member (pid ${member}) still ran after the leader exited`).not.toBeNull();
      await waitUntil(() => readStat(member)?.pgrp === member, 5000, `the member ${member} to lead a group of its own`);
      expect(groupAlive(started.leader.pid)).toBe(false);
      const kill = vi.spyOn(process, 'kill');
      try {
        tracker.killAll();
        expect(signalsSent(kill)).toEqual([]);
      } finally {
        kill.mockRestore();
      }
      expect(procState(member), 'the moved process was not signalled').not.toBeNull();
    } finally {
      tracker.close();
      if (member > 1 && procState(member) !== null) spawnSync('kill', ['-KILL', String(member)], { timeout: 5000 });
    }
  }, CLEANUP_TIMEOUT_MS);

  test('a clean-up that runs before the tracker saw the exit of the leader (an earlier exit listener) treats the leader as gone', async () => {
    const tracker = trackProcessGroups();
    const kill = vi.spyOn(process, 'kill');
    try {
      const leader = spawn('true', [], { detached: true, stdio: 'ignore' });
      // Registered before `add`, so it runs first when the leader exits: the leader is reaped, its group is empty.
      const sent = new Promise((resolve) =>
        leader.once('exit', () => {
          tracker.killAll();
          resolve(signalsSent(kill));
        }),
      );
      tracker.add(leader);
      expect(await within(sent, 3000, 'the leader to exit')).toEqual([]);
    } finally {
      kill.mockRestore();
      tracker.close();
    }
  });

  test('a clean-up that runs before the tracker saw the exit of the leader still kills a member left in the group', async () => {
    const tracker = trackProcessGroups();
    const pidFile = join(lockDir(), 'left.pid');
    let member = 0;
    try {
      const leader = spawn('bash', ['-c', `sleep 30 >/dev/null 2>&1 & echo $! > ${pidFile}; disown; exit 0`], { detached: true, stdio: 'ignore' });
      const cleaned = new Promise((resolve) => leader.once('exit', () => resolve(tracker.killAll())));
      tracker.add(leader);
      await within(cleaned, 3000, 'the leader to exit');
      member = await pidIn(pidFile, 1000);
      expect(await deadWithin(member, 3000)).toBe(true);
    } finally {
      tracker.close();
      if (member > 1 && procState(member) !== null) spawnSync('kill', ['-KILL', String(member)], { timeout: 5000 });
    }
  }, CLEANUP_TIMEOUT_MS);

  describe('with a stand-in /proc: what is recorded at the exit of the leader, and what happens to it later', () => {
    // Every case is one the real system makes too rare or too slow to stage (a pid or a group id handed out again
    // needs the pid counter to wrap around), so the process table is a directory of `<pid>/stat` files, the leader an
    // EventEmitter with the fields `add` reads, and `process.kill` a mock: no real process gets a signal.
    const LEADER = 1000;

    function standIn() {
      const dir = mkdtempSync(join(tmpdir(), 'heavy-proc-'));
      created.push(dir);
      /** Writes the stat line of `pid`: process group `pgrp` (field 5), start time `startTime` (field 22). */
      const set = (pid, pgrp, startTime) => {
        mkdirSync(join(dir, String(pid)), { recursive: true });
        writeFileSync(join(dir, String(pid), 'stat'), `${pid} (sleep) S 1 ${pgrp} ${pgrp} 0 -1 4194560 104 0 0 0 0 0 0 0 20 0 1 0 ${startTime} 3444736 450\n`);
      };
      const drop = (pid) => rmSync(join(dir, String(pid)), { recursive: true, force: true });
      const groupLive = (id) => readdirSync(dir).some((name) => parseStat(readFileSync(join(dir, name, 'stat'), 'utf8'))?.pgrp === id);
      // `kill -0` on a group answers from the stand-in table; any other signal is recorded, never sent.
      const kill = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
        if (signal === 0 && !groupLive(-pid)) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
        return true;
      });
      const tracker = trackProcessGroups({ procDir: dir });
      const leader = Object.assign(new EventEmitter(), { pid: LEADER, exitCode: null, signalCode: null });
      tracker.add(leader);
      const exitLeader = () => {
        leader.exitCode = 0;
        leader.emit('exit', 0, null);
      };
      const done = () => {
        kill.mockRestore();
        tracker.close();
      };
      return { set, drop, kill, tracker, exitLeader, done };
    }

    test('a recorded process still in the group: the group gets SIGKILL', () => {
      const proc = standIn();
      try {
        proc.set(1001, LEADER, 50);
        proc.exitLeader();
        proc.tracker.killAll();
        expect(signalsSent(proc.kill)).toEqual([[-LEADER, 'SIGKILL']]);
      } finally {
        proc.done();
      }
    });

    test('the pid of the recorded process given to a new process in a group with the same id: no signal', () => {
      const proc = standIn();
      try {
        proc.set(1001, LEADER, 50);
        proc.exitLeader();
        proc.set(1001, LEADER, 51); // same pid, same group id, another start time: another process
        proc.tracker.killAll();
        expect(signalsSent(proc.kill)).toEqual([]);
      } finally {
        proc.done();
      }
    });

    test('a process that joined the group after the leader exited is not recorded: once every recorded one is gone, no signal', () => {
      const proc = standIn();
      try {
        proc.set(1001, LEADER, 50);
        proc.exitLeader();
        proc.set(1002, LEADER, 70); // started in the group by 1001, after the snapshot
        proc.drop(1001);
        proc.tracker.killAll();
        expect(signalsSent(proc.kill)).toEqual([]);
      } finally {
        proc.done();
      }
    });

    test('a process outside the group when the leader exited is not recorded, even if it later joins a group with that id', () => {
      const proc = standIn();
      try {
        proc.set(1001, LEADER, 50);
        proc.set(2001, 2000, 60); // another group
        proc.exitLeader();
        proc.drop(1001);
        proc.set(2001, LEADER, 60); // same process, now in a group that reuses the id
        proc.tracker.killAll();
        expect(signalsSent(proc.kill)).toEqual([]);
      } finally {
        proc.done();
      }
    });

    test.each([
      ['the first', 1001],
      ['the second', 1002],
    ])('two recorded processes, %s gone: the other one is still in the group, so it gets SIGKILL', (_, gone) => {
      const proc = standIn();
      try {
        proc.set(1001, LEADER, 50);
        proc.set(1002, LEADER, 70);
        proc.exitLeader();
        proc.drop(gone);
        proc.tracker.killAll();
        expect(signalsSent(proc.kill)).toEqual([[-LEADER, 'SIGKILL']]);
      } finally {
        proc.done();
      }
    });

    test('a leader not reaped yet gets the signal without reading the process table (a system without /proc)', () => {
      const proc = standIn();
      try {
        proc.tracker.killAll(); // the stand-in table is empty: only the exit status of the leader tells it is there
        expect(signalsSent(proc.kill)).toEqual([[-LEADER, 'SIGKILL']]);
      } finally {
        proc.done();
      }
    });
  });

  describe('parseStat: the fields of a /proc/<pid>/stat line', () => {
    // Every field after the command name differs from its neighbours, so a field counted one off gives another value.
    const fields = ['S', '4000', '4200', '4100', '0', '-1', '4194560', '104', '0', '0', '0', '0', '0', '0', '0', '20', '0', '1', '0', '8231560', '3444736', '450', '18446744073709551615'];

    test('reads pid, state, process group (field 5) and start time (field 22, clock ticks after boot)', () => {
      expect(parseStat(`4242 (sleep) ${fields.join(' ')}\n`)).toEqual({ pid: 4242, comm: 'sleep', state: 'S', pgrp: 4200, startTime: 8231560 });
    });

    test('a command name with spaces and parentheses ends at the last ")"', () => {
      expect(parseStat(`4242 (x) Z 7 (y) ${fields.join(' ')}\n`)).toEqual({ pid: 4242, comm: 'x) Z 7 (y', state: 'S', pgrp: 4200, startTime: 8231560 });
      expect(parseStat(`4242 (a)) ${fields.join(' ')}`)).toMatchObject({ comm: 'a)', state: 'S', pgrp: 4200 });
    });

    test('a line of another shape gives null', () => {
      expect(parseStat('')).toBeNull();
      expect(parseStat('4242 sleep S 1')).toBeNull();
      expect(parseStat('4242 (sleep')).toBeNull();
      expect(parseStat(`4242 (sleep) ${fields.slice(0, 19).join(' ')}`)).toBeNull(); // no field 22
      expect(parseStat(`4242 (sleep) ${fields.with(2, 'x').join(' ')}`)).toBeNull(); // field 5 is not a number
      expect(parseStat(`x (sleep) ${fields.join(' ')}`)).toBeNull();
    });

    test('the stat line of a live process whose name holds spaces and parentheses', async () => {
      const pidFile = join(lockDir(), 'named.pid');
      // The shell renames itself (its comm) and waits for a `sleep` (`; true` keeps bash from replacing itself with that
      // last command); it leads its own group.
      const named = spawn('bash', ['-c', `printf '%s' 'a) R 1 (b' > /proc/$$/comm && echo $$ > ${pidFile} && sleep 30; true`], { detached: true, stdio: 'ignore' });
      try {
        expect(await pidIn(pidFile, 3000)).toBe(named.pid);
        await waitUntil(() => readStat(named.pid)?.state === 'S', 3000, `the shell ${named.pid} to wait for its sleep`);
        const own = readStat(process.pid);
        expect(readStat(named.pid)).toMatchObject({ pid: named.pid, comm: 'a) R 1 (b', state: 'S', pgrp: named.pid });
        // Started after this process, in clock ticks after boot.
        expect(readStat(named.pid).startTime).toBeGreaterThanOrEqual(own.startTime);
      } finally {
        forceKillGroup(named.pid);
      }
    });
  });

  test('a child that could not be started is not recorded: the clean-up sends no signal for it', async () => {
    const tracker = trackProcessGroups();
    const kill = vi.spyOn(process, 'kill');
    try {
      const missing = spawn(join(tmpdir(), 'no-such-command-for-heavy-tests'), [], { detached: true, stdio: 'ignore' });
      const failed = new Promise((resolve) => missing.once('error', resolve));
      tracker.add(missing);
      expect(missing.pid).toBeUndefined();
      await within(failed, 3000, 'the spawn error of a missing command');
      tracker.killAll();
      expect(kill).not.toHaveBeenCalled();
    } finally {
      kill.mockRestore();
      tracker.close();
    }
  });

  test('closing a tracker removes its handlers, and closing it twice is harmless', () => {
    const events = ['SIGINT', 'SIGTERM', 'exit'];
    const before = events.map((event) => process.listenerCount(event));
    const tracker = trackProcessGroups();
    expect(events.map((event) => process.listenerCount(event))).toEqual(before.map((count) => count + 1));
    tracker.close();
    tracker.close();
    tracker.killAll();
    expect(events.map((event) => process.listenerCount(event))).toEqual(before);
  });

  describe('in a process that stops (a stand-in for the runner of this file)', () => {
    /**
     * Starts the stand-in runner (scripts/fixtures/process-groups-harness.mjs): it tracks a detached group of a bash
     * leader and a `sleep 30`, and prints the group id and the pid of `sleep` once both run.
     */
    async function startRunner(mode = 'plain') {
      const runner = spawn(process.execPath, [harness, mode], { stdio: ['ignore', 'pipe', 'pipe'] });
      const output = { stdout: '', stderr: '' };
      runner.stdout.setEncoding('utf8').on('data', (chunk) => (output.stdout += chunk));
      runner.stderr.setEncoding('utf8').on('data', (chunk) => (output.stderr += chunk));
      const ended = new Promise((resolve) => runner.once('exit', (code, signal) => resolve({ code, signal })));
      try {
        await waitUntil(() => /^\d+ \d+\n/.test(output.stdout), 5000, 'the stand-in runner to print its group');
      } catch (error) {
        runner.kill('SIGKILL');
        throw new Error(`${error.message}; its stderr: ${JSON.stringify(output.stderr)}`);
      }
      const [group, sleeper] = output.stdout.split('\n')[0].split(' ').map(Number);
      return { runner, output, ended, group, sleeper };
    }

    /** Stops whatever a failed assertion left running, without the helpers under test. */
    function stop({ runner, group }) {
      runner.kill('SIGKILL');
      if (group > 1) forceKillGroup(group);
    }

    // Each test starts a Node process (about 0.1 s measured at a load average of 9, test green). Its waits are bounded
    // one by one and add up to at most 15 s (5 + 3 + 3 + 1 + 3): 20 s, above the 5 s default, lets a wait that expires
    // report what it awaited instead of a bare test timeout.
    test.each(['SIGINT', 'SIGTERM'])(
      '%s to the runner: the group gets SIGKILL, and the runner still ends by that signal',
      async (signal) => {
        const started = await startRunner();
        try {
          expect(groupAlive(started.group)).toBe(true);
          started.runner.kill(signal);
          expect(await within(started.ended, 3000, `the runner to end after ${signal}`)).toEqual({ code: null, signal });
          await waitUntil(() => groupGone(started.group), 3000, `the process group ${started.group} to be gone`);
          expect(await deadWithin(started.sleeper, 1000)).toBe(true);
        } finally {
          stop(started);
        }
      },
      20_000,
    );

    test(
      'the runner exits (process.exit): the group gets SIGKILL and the exit code is kept',
      async () => {
        const started = await startRunner();
        try {
          started.runner.kill('SIGUSR2'); // the stand-in calls process.exit(0)
          expect(await within(started.ended, 3000, 'the runner to exit')).toEqual({ code: 0, signal: null });
          await waitUntil(() => groupGone(started.group), 3000, `the process group ${started.group} to be gone`);
          expect(await deadWithin(started.sleeper, 1000)).toBe(true);
        } finally {
          stop(started);
        }
      },
      20_000,
    );

    test(
      'a runner with its own SIGTERM listener: the group gets SIGKILL, and that listener alone decides, called once',
      async () => {
        const started = await startRunner('other-listener');
        try {
          started.runner.kill('SIGTERM');
          await waitUntil(() => started.output.stdout.includes('other listener call 1\n'), 3000, 'the SIGTERM listener of the runner');
          await waitUntil(() => groupGone(started.group), 3000, `the process group ${started.group} to be gone`);
          expect(await deadWithin(started.sleeper, 1000)).toBe(true);
          // The runner is still alive: its own listener did not end it, and SIGTERM was not raised again past it.
          expect(procState(started.runner.pid)).not.toBeNull();
          started.runner.kill('SIGUSR2');
          expect(await within(started.ended, 3000, 'the runner to exit')).toEqual({ code: 0, signal: null });
          expect(started.output.stdout).not.toContain('other listener call 2');
        } finally {
          stop(started);
        }
      },
      20_000,
    );
  });

  describe('core dumps and disk space', () => {
    const prlimitPresent = spawnSync('prlimit', ['--version']).status === 0;
    const fakeWsl = (dir) => {
      const file = join(dir, 'proc-version');
      writeFileSync(file, 'Linux version 6.0.0-microsoft-standard-WSL2\n');
      return file;
    };
    // Starts the script with a higher soft core limit (when the hard limit allows it), so that a limit already set on the session does not hide a script that sets none.
    const raised = (args) => ['-c', 'prlimit --core=4096: --pid $$ 2>/dev/null; exec "$@"', 'raise', 'bash', script, ...args];

    test('the command runs with the soft RLIMIT_CORE at 1, also a grandchild; the hard limit is not lowered', () => {
      expect(prlimitPresent, 'prlimit (util-linux) must exist where the tests run').toBe(true);
      const soft = 'prlimit --core --noheadings --raw --output=SOFT --pid $$';
      const hard = 'prlimit --core --noheadings --raw --output=HARD --pid $$';
      const result = spawnSync('bash', raised(['bash', '-c', `${soft}; bash -c '${soft}'; ${hard}`]), { env: env(lockDir()), encoding: 'utf8' });
      expect(result.status).toBe(0);
      const [child, grandchild, hardLimit] = result.stdout.trim().split('\n');
      expect(child).toBe('1');
      expect(grandchild).toBe('1');
      expect(hardLimit).not.toBe('0');
    });

    test('inside another heavy step the limit is set too', () => {
      expect(prlimitPresent, 'prlimit (util-linux) must exist where the tests run').toBe(true);
      const inner = `bash ${script} prlimit --core --noheadings --raw --output=SOFT --pid $$`;
      const result = spawnSync('bash', raised(['bash', '-c', inner]), { env: env(lockDir()), encoding: 'utf8' });
      expect(result.stdout.trim()).toBe('1');
    });

    test('a threshold that is not a whole number: 64, the command did NOT run (decimal, text, overflow, negative)', () => {
      const dir = lockDir();
      for (const value of ['999999.5', '1.5', '08', '010', '1000000', 'abc', '99999999999', '-1', '']) {
        const marker = join(dir, `ran-${value.length}`);
        const result = spawnSync('bash', [script, 'touch', marker], { env: env(dir, { HEAVY_WSL_FILE: fakeWsl(dir), HEAVY_MIN_FREE_GB: value }), encoding: 'utf8' });
        if (value === '') {
          // Empty counts as unset: the default of 10 GB applies and the command runs.
          expect(result.status, 'empty').toBe(0);
          continue;
        }
        expect(result.status, value).toBe(64);
        expect(result.stderr).toContain('HEAVY_MIN_FREE_GB must be a whole number');
        expect(existsSync(marker), value).toBe(false);
      }
    });

    test('without prlimit it says so and goes on', () => {
      const dir = lockDir();
      // A PATH with the commands the script needs but without prlimit.
      const bin = join(dir, 'bin');
      mkdirSync(bin);
      for (const name of ['bash', 'cut', 'awk', 'seq', 'sleep', 'date', 'nproc', 'id', 'flock', 'mkdir', 'grep', 'df', 'true', 'env']) {
        const found = spawnSync('bash', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
        if (found !== '') symlinkSync(found, join(bin, name));
      }
      const result = spawnSync(join(bin, 'bash'), [script, 'true'], { env: env(dir, { PATH: bin }), encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stderr).toContain("'prlimit' is missing");
    });

    // Smoke test run by hand (HEAVY_CRASH_SMOKE=1 and WSL_CRASH_DIR set to the folder of the crashes of WSL, no default): a regression in the limit would leave a copy of about 4.7 GB on the Windows disk, so it never runs by default.
    test('a node that aborts leaves no copy of its memory: the folder of the crashes of WSL gets no new file', () => {
      if (process.env['HEAVY_CRASH_SMOKE'] !== '1' || !process.env['WSL_CRASH_DIR'] || !prlimitPresent || !existsSync('/proc/sys/kernel/core_pattern')) return;
      const crashes = process.env['WSL_CRASH_DIR'];
      const before = existsSync(crashes) ? readdirSync(crashes).sort() : undefined;
      const result = spawnSync('bash', [script, process.execPath, '-e', 'process.abort()'], { env: env(lockDir()), encoding: 'utf8' });
      // SIGABRT: 134 from the shell.
      expect(result.status).toBe(134);
      if (before !== undefined) expect(readdirSync(crashes).sort()).toEqual(before);
    });

    test('in WSL, with less free space than the threshold: 75, the command did NOT run', () => {
      const dir = lockDir();
      const marker = join(dir, 'ran');
      const result = spawnSync('bash', [script, 'touch', marker], { env: env(dir, { HEAVY_WSL_FILE: fakeWsl(dir), HEAVY_MIN_FREE_GB: '999999' }), encoding: 'utf8' });
      expect(result.status).toBe(75);
      expect(result.stderr).toMatch(/only \d+ GB free on .*below the threshold of 999999 GB.*did NOT run \(exit 75\)/);
      expect(existsSync(marker)).toBe(false);
    });

    test('in WSL, with enough free space (threshold 0): it runs; the default threshold is 10 GB', () => {
      const dir = lockDir();
      const ok = spawnSync('bash', [script, 'true'], { env: env(dir, { HEAVY_WSL_FILE: fakeWsl(dir), HEAVY_MIN_FREE_GB: '0' }) });
      expect(ok.status).toBe(0);
      expect(readFileSync(script, 'utf8')).toContain('${HEAVY_MIN_FREE_GB:-10}');
    });

    /** A `df` in the PATH that reports `availableKb` free and `usedKb` used (or fails), so the free space is under the test's control. */
    function fakeDf(dir, { availableKb, usedKb = 1, fail = false }) {
      const bin = join(dir, 'fakebin');
      mkdirSync(bin, { recursive: true });
      const body = fail
        ? 'echo "df: I/O error" >&2; exit 1'
        : `echo "Filesystem 1024-blocks Used Available Capacity Mounted on"; echo "fake 99999999999 ${String(usedKb)} ${String(availableKb)} 1% ${dir}"`;
      writeFileSync(join(bin, 'df'), `#!/bin/bash\n${body}\n`);
      chmodSync(join(bin, 'df'), 0o755);
      return `${bin}:${process.env['PATH']}`;
    }
    const GIB = 1024 * 1024;

    /** Runs `touch` in a fake WSL with the free space given (and the threshold, when set): the exit code and whether it ran. */
    function withFreeSpace(df, extra = {}) {
      const dir = lockDir();
      const marker = join(dir, 'ran');
      const result = spawnSync('bash', [script, 'touch', marker], { env: env(dir, { HEAVY_WSL_FILE: fakeWsl(dir), PATH: fakeDf(dir, df), ...extra }), encoding: 'utf8' });
      return { status: result.status, ran: existsSync(marker), stderr: result.stderr };
    }

    test('the default threshold is 10 GiB: 9 does not start, exactly 10 and 11 start', () => {
      expect(withFreeSpace({ availableKb: 9 * GIB })).toMatchObject({ status: 75, ran: false });
      expect(withFreeSpace({ availableKb: 10 * GIB })).toMatchObject({ status: 0, ran: true });
      expect(withFreeSpace({ availableKb: 11 * GIB })).toMatchObject({ status: 0, ran: true });
    });

    test('the free space is the Available column, not the Used one', () => {
      expect(withFreeSpace({ availableKb: 1 * GIB, usedKb: 500 * GIB })).toMatchObject({ status: 75, ran: false });
      expect(withFreeSpace({ availableKb: 500 * GIB, usedKb: 1 * GIB })).toMatchObject({ status: 0, ran: true });
    });

    test('a threshold set by the environment is in GiB', () => {
      expect(withFreeSpace({ availableKb: 100 * GIB }, { HEAVY_MIN_FREE_GB: '101' })).toMatchObject({ status: 75, ran: false });
      expect(withFreeSpace({ availableKb: 100 * GIB }, { HEAVY_MIN_FREE_GB: '100' })).toMatchObject({ status: 0, ran: true });
    });

    test('a `df` that fails: 75 with a clear line, the command did NOT run', () => {
      const result = withFreeSpace({ fail: true });
      expect(result.status).toBe(75);
      expect(result.ran).toBe(false);
      expect(result.stderr).toMatch(/cannot read the free space of .*the step did NOT run \(exit 75\)/);
    });

    test('outside WSL the check is skipped', () => {
      const dir = lockDir();
      const result = spawnSync('bash', [script, 'true'], { env: env(dir, { HEAVY_MIN_FREE_GB: '999999' }) });
      expect(result.status).toBe(0);
    });
  });
});
