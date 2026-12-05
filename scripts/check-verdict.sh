#!/usr/bin/env bash
# check-verdict.sh: a reliable local verdict for `npm run check`.
#
# Usage: scripts/heavy.sh --class build scripts/check-verdict.sh
#
# Runs `npm run check` unchanged, logging to a file (its path is printed first). If only Vitest test files of the
# unit step failed, it re-runs those files once, in series, then the steps the first run never reached (and, once,
# a workspace test script npm reports failed whose output names no file). A failure npm reports for one script of
# a workspace never re-runs the other scripts of that workspace. The last line of the output is exactly one of:
#   VERDICT: GREEN
#   VERDICT: GREEN-AFTER-SERIAL (<files>)
#   VERDICT: RED (<step or file>)
# Exit code 0 only for the first two. All the logic is in scripts/check-verdict.mjs.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
exec node "$here/check-verdict.mjs" "$@"
