// The process groups a test file starts (children spawned with `detached: true`, each the leader of its own group) and
// their clean-up, so none of them outlives the process that runs the tests. A detached group gets neither the SIGINT of
// a terminal nor the SIGTERM that ends the runner: without this, a run interrupted while `heavy.sh` held a slot left
// heavy.sh, its command and a `flock` it waited in alive, with the lock still taken.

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
 * Starts tracking process groups for the current process. `add(child)` records the group of a child spawned with
 * `detached: true`; `killAll()` sends SIGKILL to every recorded group and forgets them; `close()` does the same and
 * removes the handlers below. All three are idempotent: a group already gone is skipped silently.
 *
 * The groups are killed when this process gets SIGINT or SIGTERM and when it exits (`process.exit`, the end of the
 * event loop). After a signal the handlers are removed and, when no other listener of that signal is left, the signal
 * is raised again, so the process still ends the way it would have without the clean-up (killed by the signal); when
 * the process has other listeners of that signal, they decide, as they would have.
 *
 * A group is forgotten when its leader exits with no other member left, so a later `killAll` never signals a group id
 * that the system may have given to an unrelated process since; a group whose leader left a member behind (a process
 * started in the background) stays recorded until it is killed.
 */
export function trackProcessGroups() {
  const groups = new Set();

  function killAll() {
    for (const pid of groups) killGroup(pid, 'SIGKILL');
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
      const pid = child.pid;
      if (pid === undefined) return; // not started: the `error` event of the child reports it
      groups.add(pid);
      child.once('exit', () => {
        if (!groupAlive(pid)) groups.delete(pid);
      });
    },
    killAll,
    close,
  };
}
