// A stand-in for the process that runs the heavy.sh tests, for scripts/heavy-script.test.mjs: it tracks one detached
// process group (a bash leader and a `sleep 30` it started in the background, as heavy.sh and its command), prints
// "<group id> <pid of sleep>" once both run, and stays alive until a signal ends it. SIGUSR2 ends it through
// `process.exit(0)`. With the argument `other-listener` it also has a SIGTERM listener of its own, registered after the
// clean-up, that prints one line per call.
import { spawn } from 'node:child_process';
import { trackProcessGroups } from '../process-groups.mjs';

const groups = trackProcessGroups();
const keepAlive = setInterval(() => {}, 1 << 30);
process.on('SIGUSR2', () => {
  clearInterval(keepAlive);
  process.exit(0);
});
if (process.argv[2] === 'other-listener') {
  let calls = 0;
  process.on('SIGTERM', () => {
    calls += 1;
    process.stdout.write(`other listener call ${calls}\n`);
  });
}

const leader = spawn('bash', ['-c', 'sleep 30 & echo $!; wait'], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
groups.add(leader);
leader.stdout.setEncoding('utf8').once('data', (line) => process.stdout.write(`${leader.pid} ${line.trim()}\n`));
