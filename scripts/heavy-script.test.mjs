// `scripts/heavy.sh`: the heavy steps of the agents queue on the machine, by class (e2e: 1 slot, build: 2 slots),
// behind lock files shared by every project, and start only with room on the machine (CPU pressure and load).
// Ported from the reference implementation's tests; the load and the pressure are faked through the environment
// overrides, so the outcome never depends on the real load of the machine.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

const script = join(import.meta.dirname, 'heavy.sh');

const created = [];

function lockDir() {
  const dir = mkdtempSync(join(tmpdir(), 'heavy-'));
  created.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

function env(dir, extra = {}) {
  const base = {
    ...process.env,
    HEAVY_LOCK_DIR: dir,
    HEAVY_MAX_LOAD: '100000',
    HEAVY_MAX_CPU_PRESSURE: '1000',
    HEAVY_POLL_SECONDS: '0.05',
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
 * How long one run of heavy.sh may last in these tests. The longest expected runs are a give-up after
 * HEAVY_WAIT_MAX_SECONDS=1 (under 2 s: bash counts whole seconds) and a step queued behind a paired step that waits
 * 3 s in vain (about 3.5 s); it stays below the 5 s timeout of a test, so the error of `startHeavy` is what a test that
 * would otherwise wait forever reports.
 */
const HEAVY_LIMIT_MS = 4000;

/** Sends `signal` to the whole process group led by `pid`; a group already gone is fine. */
function killGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch {
    // the group has already ended
  }
}

/**
 * Starts heavy.sh with `args` in its own process group. heavy.sh is not trusted to end by itself (a slot lock taken
 * blocking, a give-up that never comes): past `limitMs` the whole group (heavy.sh, its command, a `flock` it waits in)
 * gets SIGKILL and `done` rejects with an error naming `awaited`, so a test fails within its timeout instead of hanging.
 * An asynchronous run, not `spawnSync`: a blocked event loop stops this deadline and the test timeout alike, and
 * `spawnSync` returns only once every process holding its output pipes has ended (a `flock` left waiting would keep
 * them open). `done` resolves with { status, signal, stdout, stderr } once heavy.sh and its output have ended.
 */
function startHeavy(args, { env: environment, awaited, input, limitMs = HEAVY_LIMIT_MS }) {
  const child = spawn('bash', [script, ...args], { env: environment, detached: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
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
      const child = spawn('bash', [script, 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`], { env: env(dir), stdio: 'ignore' });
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
