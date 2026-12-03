#!/usr/bin/env bash
# Prepares a fresh git worktree so that `npm run check` can run: installs the dependencies from the
# lockfile, builds the packages once and verifies that the binaries the check needs resolve.
#
#   scripts/worktree-setup.sh
#
# - Run it as the first step in every new worktree (never symlink node_modules from another checkout).
# - Idempotent: running it again reinstalls the same locked tree and verifies again.
# - Can be run from any subdirectory of the worktree: it always works on the worktree root.
# - Does not modify tracked files (`npm ci` never writes package.json or the lockfile; `dist` is ignored).
# - Exit codes: 0 ready; 1 setup failed (the message on stderr says what); 64 not inside a repository.
#
# The install is a heavy step: on a busy machine run it as `scripts/heavy.sh --class build scripts/worktree-setup.sh`.
set -u

fail() {
  echo "worktree-setup: $1" >&2
  exit "${2:-1}"
}

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || fail "cannot resolve the script directory"
root=$(git -C "$script_dir" rev-parse --show-toplevel 2>/dev/null) || fail "not inside a git repository (${script_dir})" 64
cd "$root" || fail "cannot enter ${root}"

command -v node >/dev/null 2>&1 || fail "node is not installed or not in the PATH"
command -v npm >/dev/null 2>&1 || fail "npm is not installed or not in the PATH"
[ -f package.json ] || fail "package.json not found in ${root}"
[ -f package-lock.json ] || fail "package-lock.json not found in ${root}: 'npm ci' needs the lockfile"

echo "worktree-setup: installing dependencies in ${root} (npm ci --prefer-offline)"
# --prefer-offline uses the local cache and falls back to the network for what the cache lacks.
npm ci --prefer-offline || fail "'npm ci --prefer-offline' failed (see the output above)"

# The binaries that the steps of `npm run check` call.
missing=""
for bin in eslint tsc vitest; do
  [ -x "node_modules/.bin/${bin}" ] || missing="${missing} ${bin}"
done
[ -z "$missing" ] || fail "after the install these binaries do not resolve in node_modules/.bin:${missing}"

# `npm run check` type-checks the packages against each other's built output (`dist`), and CI builds before it
# type-checks: a fresh worktree has no `dist`, so build once here or the first check fails on missing modules.
echo "worktree-setup: building the packages (npm run build)"
npm run build || fail "'npm run build' failed (see the output above)"

# `npm run check` must be a defined script.
npm pkg get scripts.check 2>/dev/null | grep -q 'npm run lint' || fail "the 'check' script is not defined in package.json"

echo "worktree-setup: ready, 'npm run check' can start"
