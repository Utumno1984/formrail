#!/usr/bin/env bash
# heavy.sh v2.5: heavy steps of the agents queue on this machine, shared by every project that uses it.
# Reference implementation: change it here first, then copy it identical into the other projects (same lock
# directory, same classes, same tests).
#
# Usage: scripts/heavy.sh [--class e2e|build] <command> [args...]
#   --class e2e    (default) e2e, visual, Docker and database containers, Storybook build: 1 slot on the machine
#   --class build  build, the whole unit suite, a full lint, mutations in series: 2 slots on the machine
# A single test file is not a heavy step: run it directly.
#
# What it does:
#   1. takes a free slot of the class: one lock file per slot in HEAVY_LOCK_DIR, shared by the projects;
#   2. then waits until the machine has room (decision of Daniele of 03/12/2026): the CPU pressure of the last 10 s
#      (`some avg10` of /proc/pressure/cpu) below HEAVY_MAX_CPU_PRESSURE (default 40, in %) and the load of the last
#      minute at most HEAVY_MAX_LOAD (default: the number of cores). Without /proc/pressure/cpu only the load counts;
#   3. runs the command in the foreground, without passing the lock to it (a container or daemon left running does
#      not keep the slot), with HEAVY_LOCK_HELD set so a heavy.sh inside it runs at once instead of waiting for itself;
#   4. exits with the exit code of the command.
# The command must work in the foreground until its work is done: `docker compose up -d` or `cmd &` would free the slot
# while the load goes on. Put start, tests and stop in one command, keeping the exit code of the tests:
#   bash -c 'npm run db:up && <tests>; rc=$?; npm run db:down; exit $rc'
# (without rc the exit code would be the one of the stop, and a red test would look green).
# The slot is released when this script ends, also on a crash. After HEAVY_WAIT_MAX_SECONDS (default 1800) it gives up
# with exit code 75: the step did NOT run. That is never a pass, and it is reported, not retried in a loop.
set -euo pipefail

log() { echo "heavy.sh $(date +%T): $*" >&2; }

usage() { echo "heavy.sh: $1. Usage: scripts/heavy.sh [--class e2e|build] <command> [args...]" >&2; exit 64; }

class=e2e
if [ "${1-}" = "--class" ]; then
  [ "$#" -ge 2 ] || usage "missing class"
  class=$2
  shift 2
fi
case "$class" in
  e2e) slots=1 ;;
  build) slots=2 ;;
  *) usage "unknown class '$class'" ;;
esac
[ "$#" -gt 0 ] || usage "missing command"

# Inside another heavy step: its slot already counts for this work.
if [ -n "${HEAVY_LOCK_HELD-}" ]; then exec "$@"; fi

dir="${HEAVY_LOCK_DIR:-${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/heavy-steps}"
max_load="${HEAVY_MAX_LOAD:-$(nproc)}"
max_pressure="${HEAVY_MAX_CPU_PRESSURE:-40}"
loadavg_file="${HEAVY_LOADAVG_FILE:-/proc/loadavg}"
pressure_file="${HEAVY_PRESSURE_FILE:-/proc/pressure/cpu}"

# "load 3.10, pressure 12.5%": what the machine shows now.
machine() {
  local load pressure=n/a
  load=$(cut -d' ' -f1 "$loadavg_file")
  [ -r "$pressure_file" ] && pressure="$(awk '/^some/ { sub("avg10=", "", $2); print $2 }' "$pressure_file")%"
  echo "load $load, pressure $pressure"
}

# Success when the machine has room: load at most max_load and, where readable, pressure below max_pressure.
has_room() {
  # +0 on both sides: a numeric comparison, never a comparison of texts ("50.48" < "1000" is false as text).
  awk -v max="$max_load" '{ exit !($1 + 0 <= max + 0) }' "$loadavg_file" || return 1
  [ -r "$pressure_file" ] || return 0
  awk -v max="$max_pressure" '/^some/ { sub("avg10=", "", $2); exit !($2 + 0 < max + 0) }' "$pressure_file"
}
wait_max="${HEAVY_WAIT_MAX_SECONDS:-1800}"
poll="${HEAVY_POLL_SECONDS:-10}"

give_up() {
  log "waited ${wait_max}s for $1; the step did NOT run (exit 75). Report it, do not retry in a loop."
  exit 75
}

if ! mkdir -p "$dir" 2>/dev/null || [ ! -w "$dir" ]; then
  log "cannot use the lock directory $dir; the step did NOT run (exit 75)."
  exit 75
fi

started=$SECONDS
said=0
fd=
while :; do
  for i in $(seq 1 "$slots"); do
    if ! exec {fd}>>"$dir/$class.$i.lock"; then
      log "cannot open the lock file $dir/$class.$i.lock; the step did NOT run (exit 75)."
      exit 75
    fi
    if flock -n "$fd"; then break 2; fi
    exec {fd}>&-
    fd=
  done
  [ $((SECONDS - started)) -ge "$wait_max" ] && give_up "a free '$class' slot ($dir)"
  [ "$said" -eq 0 ] && { log "every '$class' slot is busy, waiting in the queue..."; said=1; }
  sleep "$poll"
done

said=0
until has_room; do
  [ $((SECONDS - started)) -ge "$wait_max" ] && give_up "room on the machine: load at most $max_load and pressure below $max_pressure% (now $(machine))"
  [ "$said" -eq 0 ] && { log "no room yet ($(machine); limits: load $max_load, pressure $max_pressure%), waiting..."; said=1; }
  sleep "$poll"
done

[ $((SECONDS - started)) -gt 0 ] && log "slot '$class' taken after $((SECONDS - started))s, starting."
# The command runs as a child that this script waits for, so a SIGINT or SIGTERM sent to this script alone (not to the
# whole process group) reaches the command too: without the forward, SIGTERM freed the slot and left the command running.
# A child started with `&` in a script ignores SIGINT, so both signals are forwarded as SIGTERM. `0<&0` keeps the
# standard input of the command (a background child would get /dev/null).
# The trap is set before the launch: a signal in between would stop this script and leave the command running.
child=
stopped=0
trap 'stopped=1; [ -z "$child" ] || kill -TERM "$child" 2>/dev/null || true' INT TERM
HEAVY_LOCK_HELD="$class" "$@" {fd}>&- 0<&0 &
child=$!
[ "$stopped" -eq 0 ] || kill -TERM "$child" 2>/dev/null || true
set +e
status=0
while :; do
  wait "$child"
  status=$?
  kill -0 "$child" 2>/dev/null || break
done
set -e
exit "$status"
