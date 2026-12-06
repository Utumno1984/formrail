// The process groups a test file starts (children spawned with `detached: true`, each the leader of its own group) and
// their clean-up, so none of them outlives the process that runs the tests. A detached group gets neither the SIGINT of
// a terminal nor the SIGTERM that ends the runner: without this, a run interrupted while `heavy.sh` held a slot left
// heavy.sh, its command and a `flock` it waited in alive, with the lock still taken.
import { readdirSync, readFileSync } from 'node:fs';

/** Sends `signal` to the whole process group led by `pid`; a group already gone is fine. */
export function killGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch {
    // the group has already ended
  }
}

/** True while at least one process of the group led by `pid` exists (`kill -0` on the group; a zombie still counts). */
export function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * The fields of a `/proc/<pid>/stat` line this module reads: { pid, comm, state, pgrp, startTime } (fields 1, 2, 3, 5
 * and 22 of proc(5); `startTime` in clock ticks after boot), or null for a line of another shape. The command name
 * (field 2) sits between parentheses and may itself hold spaces and parentheses: it ends at the LAST `)` of the line,
 * and every later field is counted from there.
 */
export function parseStat(line) {
  // `(.*)` is greedy: the name runs to the last ") " of the line (every later field is a number or a state letter)
  const match = /^(\d+) \((.*)\) (.+)$/s.exec(line.trimEnd());
  if (match === null) return null;
  const rest = match[3].split(' '); // rest[0] is field 3, so field N is rest[N - 3]
  const pgrp = Number(rest[5 - 3]);
  const startTime = Number(rest[22 - 3]);
  if (!Number.isInteger(pgrp) || !Number.isInteger(startTime)) return null;
  return { pid: Number(match[1]), comm: match[2], state: rest[0], pgrp, startTime };
}

/** `parseStat` of the process `pid` under `procDir`, or null when it is gone (a zombie is still there, in state Z). */
function readStat(procDir, pid) {
  try {
    return parseStat(readFileSync(`${procDir}/${pid}/stat`, 'utf8'));
  } catch {
    return null;
  }
}

/** Every process of the group `id` now (zombies included), as { pid, startTime }; empty without `procDir`. */
function groupMembers(procDir, id) {
  let names;
  try {
    names = readdirSync(procDir);
  } catch {
    return [];
  }
  const members = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    const stat = readStat(procDir, name);
    if (stat !== null && stat.pgrp === id) members.push({ pid: stat.pid, startTime: stat.startTime });
  }
  return members;
}

/** True while `member` (a { pid, startTime } recorded earlier) is still that same process, and still in the group `id`. */
function stillInGroup(procDir, member, id) {
  const stat = readStat(procDir, member.pid);
  return stat !== null && stat.startTime === member.startTime && stat.pgrp === id;
}

/**
 * Starts tracking process groups for the current process. `add(child)` records the group of a child spawned with
 * `detached: true`; `killAll()` sends SIGKILL to every recorded group that is still the one this tracker recorded, and
 * forgets them all; `close()` does the same and removes the handlers below. All three are idempotent.
 *
 * The groups are killed when this process gets SIGINT or SIGTERM and when it exits (`process.exit`, the end of the
 * event loop). After a signal the handlers are removed and, when no other listener of that signal is left, the signal
 * is raised again, so the process still ends the way it would have without the clean-up (killed by the signal); when
 * the process has other listeners of that signal, they decide, as they would have.
 *
 * Which group ids get a signal. A group id is the pid of its leader, and Linux gives that number to no other process
 * while any process of the group exists (a zombie included). So `killAll` signals a group only while it can tell that
 * one of its processes is still there:
 * - the leader has not been reaped yet (no exit status on the child): the leader holds the id, and it cannot have left
 *   its group (`detached: true` makes it a session leader, which cannot change group);
 * - otherwise, when the leader exited, the processes then left in its group were recorded with their start time
 *   (field 22 of `/proc/<pid>/stat`, read in the same step that handles the exit of the leader); the group gets a signal
 *   only while one of them is still the same process (same pid, same start time) and still in that group, which also
 *   reaches every process it started since. With none left, the group is forgotten without a signal.
 * What this leaves: the read of `/proc` and the signal are two steps, so between them the last such process would have
 * to end, be reaped and its group id be given to a new group (the pid counter has to wrap around for that). A process
 * started in the group after the leader exited is not recorded: if it outlives every recorded one, the group is
 * forgotten and that process is left running, the side that never signals a stranger. Without `/proc` (not Linux),
 * a group whose leader exited is forgotten the same way.
 *
 * `procDir` (default `/proc`) is where the process table is read; the tests point it to a stand-in directory.
 */
export function trackProcessGroups({ procDir = '/proc' } = {}) {
  /** group id → { child, members }; `members` is null until the exit of the leader is handled. */
  const groups = new Map();

  /** At the exit of the leader: record what is left in its group, or forget the group when nothing is. */
  function settle(id, entry) {
    if (entry.members !== null) return;
    entry.members = groupAlive(id) ? groupMembers(procDir, id) : [];
    if (entry.members.length === 0) groups.delete(id);
  }

  function stillOurs(id, entry) {
    if (entry.child.exitCode === null && entry.child.signalCode === null) return true; // the leader is not reaped
    settle(id, entry); // the leader was reaped in this same step, before the `exit` listener of `add` ran
    return entry.members.some((member) => stillInGroup(procDir, member, id));
  }

  function killAll() {
    for (const [id, entry] of groups) if (stillOurs(id, entry)) killGroup(id, 'SIGKILL');
    groups.clear();
  }

  function onSignal(signal) {
    close();
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
  }

  function close() {
    killAll();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    process.off('exit', killAll);
  }

  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  process.on('exit', killAll);

  return {
    add(child) {
      const id = child.pid;
      if (id === undefined) return; // not started: the `error` event of the child reports it
      const entry = { child, members: null };
      groups.set(id, entry);
      child.once('exit', () => settle(id, entry));
    },
    killAll,
    close,
  };
}
