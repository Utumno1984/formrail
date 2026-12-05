// Logic of scripts/check-verdict.sh: run `npm run check` unchanged, and when only Vitest files of the unit step
// failed, re-run those files once in series and then the steps the first run never reached.
//
// Principle: a false GREEN is the worst possible defect. GREEN needs `npm run check` to exit 0; GREEN-AFTER-SERIAL
// needs every re-run and every step the first run never reached to exit 0 in this process. Anything that cannot be
// classified from the log with certainty is RED.
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { delimiter, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Name used in the verdict when a Vitest failure of the unit step cannot be classified. */
export const UNIT_STEP = 'test:unit';

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;

export function stripAnsi(text) {
  return text.replace(ANSI, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/** Splits a shell command on `&&`, ignoring `&&` inside quotes. */
export function splitChain(cmd) {
  const parts = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"') {
        current += ch + (cmd[i + 1] ?? '');
        i += 1;
        continue;
      }
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '&' && cmd[i + 1] === '&') {
      parts.push(current.trim());
      current = '';
      i += 1;
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
}

/** `npm run <script> [--workspaces] [--if-present]` -> descriptor, or null when the segment is not an npm run. */
export function parseNpmRun(segment) {
  const tokens = segment.trim().split(/\s+/);
  if (tokens[0] !== 'npm' || (tokens[1] !== 'run' && tokens[1] !== 'run-script')) return null;
  const script = tokens[2];
  if (!script || script.startsWith('-')) throw new Error(`unsupported npm run segment: ${segment}`);
  let workspaces = false;
  let ifPresent = false;
  for (const flag of tokens.slice(3)) {
    if (flag === '--workspaces' || flag === '-ws') workspaces = true;
    else if (flag === '--if-present') ifPresent = true;
    else throw new Error(`unsupported npm run flag "${flag}" in: ${segment}`);
  }
  return { script, workspaces, ifPresent };
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function workspaceDirs(root, globs) {
  const dirs = [];
  for (const glob of globs) {
    if (glob.endsWith('/*')) {
      const base = join(root, glob.slice(0, -2));
      if (!existsSync(base)) continue;
      for (const entry of readdirSync(base).sort()) dirs.push(join(base, entry));
    } else if (!glob.includes('*')) {
      dirs.push(join(root, glob));
    } else {
      throw new Error(`unsupported workspaces glob: ${glob}`);
    }
  }
  return dirs.filter((dir) => existsSync(join(dir, 'package.json')));
}

/** First path-like name in a command (`node scripts/css-baseline.mjs` -> `css-baseline`), else its first word. */
export function commandName(cmd) {
  const file = cmd.match(/(?:^|\s)(?:\S*\/)?([\w.-]+?)\.[cm]?[jt]s(?:\s|$)/);
  return file ? file[1] : cmd.trim().split(/\s+/)[0];
}

export const isVitestRun = (cmd) => /^vitest\s+run(?:\s+[\w./=:@-]+)*$/.test(cmd.trim());

/**
 * Reads the chain of `check` from package.json (and of every `npm run` it references, recursively) and returns the
 * leaves in execution order. A leaf is one command; `script` is the npm script it belongs to and `banner` the npm
 * lifecycle banner its output appears under (null for the commands written directly in `check`, whose banner comes
 * before everything else). `units` are the banners npm prints, in the order it prints them: the banner of a root
 * script comes before the banners of the scripts it runs, so this is not the order of the leaves.
 */
export function buildPlan(root) {
  const rootPkg = readJson(join(root, 'package.json'));
  const leaves = [];
  const units = [];
  const workspaces = () =>
    workspaceDirs(root, rootPkg.workspaces ?? []).map((dir) => ({ dir, pkg: readJson(join(dir, 'package.json')) }));

  // npm prints `> name@version script`, or just `> script` when the package has no name or no version.
  const bannerPkg = (pkg) => (pkg.name && pkg.version ? pkg.name : '');
  const addUnit = (pkg, script, cwd) => {
    const id = `${relative(root, cwd)}|${script}`;
    if (!units.some((u) => u.id === id)) units.push({ id, key: `${bannerPkg(pkg)}|${script}` });
  };
  const pushRaw = (cmd, pkg, script, cwd) => {
    const topLevel = script === 'check' && pkg === rootPkg;
    leaves.push({
      cmd,
      cwd,
      relCwd: relative(root, cwd),
      script,
      unit: `${relative(root, cwd)}|${script}`,
      banner: topLevel ? null : { pkg: bannerPkg(pkg), script },
      name: topLevel ? commandName(cmd) : script,
      vitest: isVitestRun(cmd),
    });
  };

  const expand = (cmd, script, depth) => {
    if (depth > 10) throw new Error('npm run chain too deep');
    let ranNpm = false;
    for (const segment of splitChain(cmd)) {
      const run = parseNpmRun(segment);
      if (!run) {
        // its output would be printed after the banners of that npm run, so it would be read as part of their section
        if (ranNpm && isVitestRun(segment)) throw new Error(`vitest after an npm run in script ${script}: ${segment}`);
        pushRaw(segment, rootPkg, script, root);
        continue;
      }
      ranNpm = true;
      if (run.workspaces) {
        for (const ws of workspaces()) {
          const body = ws.pkg.scripts?.[run.script];
          if (body === undefined) {
            if (run.ifPresent) continue;
            throw new Error(`workspace ${ws.pkg.name} has no script ${run.script}`);
          }
          addUnit(ws.pkg, run.script, ws.dir);
          for (const part of splitChain(body)) {
            if (parseNpmRun(part)) throw new Error(`nested npm run in workspace script ${ws.pkg.name}:${run.script}`);
            pushRaw(part, ws.pkg, run.script, ws.dir);
            const leaf = leaves[leaves.length - 1];
            leaf.name = `${leaf.relCwd}:${run.script}`;
          }
        }
      } else {
        const body = rootPkg.scripts?.[run.script];
        if (body === undefined) throw new Error(`missing script ${run.script}`);
        addUnit(rootPkg, run.script, root);
        expand(body, run.script, depth + 1);
      }
    }
  };

  expand(rootPkg.scripts?.check ?? '', 'check', 0);
  if (leaves.length === 0) throw new Error('the check chain has no commands');
  return { rootName: rootPkg.name, leaves, units };
}

/**
 * npm lifecycle banners -> the sections of the log in order, `{ key: 'pkg|script', text }`. A banner is two `> ` lines
 * in a row: `> name@version script` (or `> script` when the package has no name or version, as the monorepo root and
 * the `tests/*` workspaces) and then `> <the command>`. Packages without a version share a key, so the sections are
 * kept apart and matched to the plan in the order npm prints the banners, never merged.
 */
export function parseSections(text) {
  const sections = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const banner = line.startsWith('> ') && (lines[i + 1] ?? '').startsWith('> ') ? line.match(/^> (?:(\S+)@([^@\s]+) )?(\S+)\s*$/) : null;
    if (banner) {
      sections.push({ key: `${banner[1] ?? ''}|${banner[3]}`, text: '' });
      i += 1;
    } else if (sections.length > 0) {
      sections.at(-1).text += `${line}\n`;
    }
  }
  return sections;
}

/**
 * The scripts npm declares failed, `{ script, path }`: for a failed workspace script npm prints
 * `npm error Lifecycle script \`<script>\` failed with error:` and then `npm error path <dir>`. Returns null when the
 * log has an `npm error path` line that does not follow a `Lifecycle script` line (a failure this script cannot name).
 */
export function npmFailures(text) {
  const failures = [];
  let script = null;
  for (const line of text.split('\n')) {
    const lifecycle = line.match(/^npm error Lifecycle script `([^`]+)` failed/);
    const path = line.match(/^npm error path (.+?)\s*$/);
    if (lifecycle) script = lifecycle[1];
    else if (path) {
      if (script === null) return null;
      failures.push({ script, path: path[1] });
      script = null;
    }
  }
  return failures;
}

const samePath = (a, b) => {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return resolve(a) === resolve(b);
  }
};

/**
 * Text of the section of every unit (a script of a package), or undefined when it did not run. Units that share a
 * banner (packages without a version) are matched to the sections in the order npm prints them (`units`, from
 * buildPlan). Returns null when the log cannot be matched to the plan with certainty.
 */
function matchSections(sections, units) {
  const byUnit = new Map();
  for (const key of new Set(units.map((u) => u.key))) {
    const mine = units.filter((u) => u.key === key);
    const found = sections.filter((section) => section.key === key);
    if (mine.length === 1) {
      if (found.length > 0) byUnit.set(mine[0].id, found.map((section) => section.text).join(''));
    } else if (found.length === mine.length) {
      mine.forEach((unit, idx) => byUnit.set(unit.id, found[idx].text));
    } else if (found.length > 0) {
      return null;
    }
  }
  return byUnit;
}

/** What Vitest's non-interactive output says about one run. */
export function parseVitest(text) {
  const summary = text.match(/^\s*Test Files\s+(.*)$/m);
  const failedCount = summary ? Number(summary[1].match(/(\d+) failed/)?.[1] ?? 0) : 0;
  const failedFiles = [];
  for (const match of text.matchAll(/^\s*FAIL\s+(?:\|[^|\n]*\|\s+)?(\S+)(?=\s|$)/gm)) {
    const file = match[1];
    if (/\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('-') && !failedFiles.includes(file)) failedFiles.push(file);
  }
  const hasErrors = /Unhandled (?:Errors?|Rejections?)/i.test(text) || /^\s*Errors\s+\d+/m.test(text);
  return { hasSummary: summary !== null, failedCount, failedFiles, hasErrors };
}

const red = (what) => ({ kind: 'red', what });

/**
 * Classifies a failed first run against the plan of buildPlan. Returns `{ kind: 'red', what }` or
 * `{ kind: 'retry', failed, pending, declared }`: `failed` are the Vitest leaves with the files to re-run in series,
 * `pending` the leaves to run once, as they are, after the re-run: the ones the first run never reached and the
 * `declared` ones, scripts npm reports failed whose section names no file to re-run.
 */
export function classify(log, { leaves, units }) {
  const text = stripAnsi(log);
  const sections = parseSections(text);
  if (sections.length === 0) return red('unclassified');
  const unclassified = red(`${UNIT_STEP}, unclassified`);
  const byUnit = matchSections(sections, units);
  if (byUnit === null) return unclassified;
  const info = leaves.map((leaf) => {
    const section = leaf.banner ? byUnit.get(leaf.unit) : undefined;
    return { leaf, section, v: leaf.vitest && section !== undefined ? parseVitest(section) : null };
  });
  const npmFailed = npmFailures(text);
  if (npmFailed === null) return unclassified;
  // a script npm declares failed is one leaf group: that script of that package, never the other scripts of the package
  const declares = (f, i) => f.script === i.leaf.script && samePath(f.path, i.leaf.cwd);
  if (npmFailed.some((f) => !info.some((i) => declares(f, i)))) return unclassified;
  const declaredFailed = (i) => npmFailed.some((f) => declares(f, i));
  const failing = (i) => i.v && (i.v.failedFiles.length > 0 || i.v.failedCount > 0 || i.v.hasErrors);

  if (!info.some(failing)) {
    const declared = info.filter(declaredFailed);
    if (declared.some((i) => i.leaf.vitest)) return unclassified;
    if (declared.length > 0) return red([...new Set(declared.map((i) => i.leaf.name))].join(', '));
    let last = -1;
    info.forEach((i, idx) => {
      if (i.section !== undefined) last = idx;
    });
    if (last === -1) return red('unclassified');
    if (info[last].v && !info[last].v.hasSummary) return unclassified;
    const candidates = [];
    if (!info[last].v) candidates.push(info[last].leaf.name);
    for (let j = last + 1; j < info.length && info[j].leaf.banner === null; j += 1) candidates.push(info[j].leaf.name);
    if (candidates.length === 0) return unclassified;
    return red([...new Set(candidates)].join(' or '));
  }

  for (const i of info) {
    if (!i.v) continue;
    if (i.v.hasErrors || !i.v.hasSummary || i.v.failedCount !== i.v.failedFiles.length) return unclassified;
  }
  const first = info.findIndex((i) => i.v && i.v.failedFiles.length > 0);
  if (first === -1) return unclassified;
  const failed = info.filter((i) => i.v && i.v.failedFiles.length > 0).map((i) => ({ leaf: i.leaf, files: i.v.failedFiles }));
  // npm says this script failed but the log gave no file to retry: run it whole, or the verdict is RED
  const declared = info.filter((i) => declaredFailed(i) && !failed.some((f) => f.leaf === i.leaf)).map((i) => i.leaf);
  const pending = info
    .filter((i, idx) => (i.leaf.vitest && i.section === undefined) || (!i.leaf.vitest && idx > first) || declared.includes(i.leaf))
    .map((i) => i.leaf);
  return { kind: 'retry', failed, pending, declared };
}

const shown = (leaf, file) => (leaf.relCwd ? `${leaf.relCwd}/${file}` : file);

export async function main(env = process.env) {
  const root = resolve(env.CHECK_VERDICT_ROOT ?? join(import.meta.dirname, '..'));
  // One fixed log per checkout, overwritten at every run, so nothing accumulates in the temporary directory.
  const logDir = join(env.CHECK_VERDICT_LOG_DIR ?? join(tmpdir(), 'check-verdict'), createHash('sha1').update(root).digest('hex').slice(0, 12));
  mkdirSync(logDir, { recursive: true });
  const logFile = join(logDir, 'check.log');
  writeFileSync(logFile, '');
  console.log(`check-verdict: full log in ${logFile}`);

  let current = null;
  let pgid = null;
  let interrupted = false;
  let interruptCode = 143;
  const verdict = (line, code) => {
    appendFileSync(logFile, `\n${line}\n`);
    console.log(line);
    process.exit(code);
  };
  const killGroup = (signal) => {
    if (pgid === null) return;
    try {
      process.kill(-pgid, signal);
    } catch {
      // the group is already gone
    }
  };
  /** Ends an interrupted run: whatever ignored SIGTERM is killed before the verdict, so nothing is left behind. */
  const interruptedVerdict = async () => {
    await new Promise((done) => setTimeout(done, 300));
    killGroup('SIGKILL');
    return verdict('VERDICT: RED (interrupted)', interruptCode);
  };
  const onSignal = (signal) => {
    if (interrupted) return;
    interrupted = true;
    interruptCode = signal === 'SIGINT' ? 130 : 143;
    killGroup('SIGTERM');
    // If the tree does not stop by itself, do not wait for it forever.
    setTimeout(() => {
      killGroup('SIGKILL');
      verdict('VERDICT: RED (interrupted)', interruptCode);
    }, 3000).unref();
    if (current === null) interruptedVerdict();
  };
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));

  const pathEnv = (cwd) =>
    [join(cwd, 'node_modules', '.bin'), join(root, 'node_modules', '.bin'), env.PATH ?? ''].join(delimiter);

  /** Runs a command, appending its output to the log; resolves with its exit code and output. */
  const run = (command, args, cwd, title) =>
    new Promise((done) => {
      appendFileSync(logFile, `\n=== ${title}: ${[command, ...args].join(' ')} (cwd ${cwd}) ===\n`);
      const fd = openSync(logFile, 'a');
      const child = spawn(command, args, {
        cwd,
        env: { ...env, PATH: pathEnv(cwd) },
        stdio: ['ignore', fd, fd],
        detached: true,
      });
      current = child;
      pgid = child.pid ?? null;
      let settled = false;
      const finish = (code) => {
        if (settled) return;
        settled = true;
        closeSync(fd);
        current = null;
        done(interrupted ? interruptCode : code);
      };
      child.once('error', () => finish(127));
      child.once('close', (code, signal) => finish(code ?? (signal ? 128 : 1)));
    });
  const lastOutput = (fromSize) => readFileSync(logFile, 'utf8').slice(fromSize);
  const logSize = () => readFileSync(logFile).length;

  const before = logSize();
  const code = await run('npm', ['run', 'check'], root, 'first run');
  if (interrupted) return interruptedVerdict();
  if (code === 0) return verdict('VERDICT: GREEN', 0);

  let outcome;
  try {
    outcome = classify(lastOutput(before), buildPlan(root));
  } catch (error) {
    appendFileSync(logFile, `\ncheck-verdict: cannot classify the failure: ${error.message}\n`);
    return verdict('VERDICT: RED (unclassified)', 1);
  }
  if (outcome.kind === 'red') return verdict(`VERDICT: RED (${outcome.what})`, 1);

  const retried = [];
  for (const { leaf, files } of outcome.failed) {
    for (const file of files) {
      if (!existsSync(resolve(leaf.cwd, file))) return verdict(`VERDICT: RED (${shown(leaf, file)}, missing)`, 1);
    }
    console.log(`check-verdict: re-running in series: ${files.map((f) => shown(leaf, f)).join(', ')}`);
    const size = logSize();
    const rerun = await run('npm', ['exec', '--', ...leaf.cmd.split(/\s+/), '--no-file-parallelism', ...files], leaf.cwd, 'serial re-run');
    if (interrupted) return interruptedVerdict();
    if (rerun !== 0) {
      const again = parseVitest(stripAnsi(lastOutput(size))).failedFiles;
      const names = (again.length > 0 ? again : files).map((f) => shown(leaf, f));
      return verdict(`VERDICT: RED (${names.join(', ')})`, 1);
    }
    retried.push(...files.map((f) => shown(leaf, f)));
  }

  for (const leaf of outcome.pending) {
    console.log(
      outcome.declared.includes(leaf)
        ? `check-verdict: running again in full the step npm reported failed without a file to re-run: ${leaf.name}`
        : `check-verdict: running the step the first run did not reach: ${leaf.name}`,
    );
    const size = logSize();
    const result = leaf.vitest
      ? await run('npm', ['exec', '--', ...leaf.cmd.split(/\s+/)], leaf.cwd, `remaining step ${leaf.name}`)
      : await run('sh', ['-c', leaf.cmd], leaf.cwd, `remaining step ${leaf.name}`);
    if (interrupted) return interruptedVerdict();
    if (result !== 0) {
      const files = leaf.vitest ? parseVitest(stripAnsi(lastOutput(size))).failedFiles : [];
      return verdict(`VERDICT: RED (${files.length > 0 ? files.map((f) => shown(leaf, f)).join(', ') : leaf.name})`, 1);
    }
  }
  return verdict(`VERDICT: GREEN-AFTER-SERIAL (${retried.join(', ')})`, 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.log(`check-verdict: internal error: ${error.stack ?? error}`);
    console.log('VERDICT: RED (internal error)');
    process.exit(1);
  });
}
