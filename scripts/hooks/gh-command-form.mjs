#!/usr/bin/env node
// PreToolUse hook (Bash): refuses a `gh` command written behind a `PATH=...` prefix or behind a `cd ... &&`.
// Such a command misses the per-subcommand permissions of .claude/settings.json and stops an unattended run on a
// permission prompt nobody answers. Anything the hook cannot read or does not recognise is left alone (fail open).
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Splits a command at `&&`, `||`, `;`, `|` and newlines that sit outside quotes. */
export function segments(command) {
  const parts = [];
  let current = '';
  let quote = null;
  let heredoc = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (ch === '\\' && quote !== "'") {
      current += ch + (command[i + 1] ?? '');
      i += 1;
    } else if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '<' && command[i + 1] === '<') {
      if (command[i + 2] === '<') {
        current += '<<<';
        i += 2;
      } else {
        const match = command.slice(i).match(/^<<(-?)\s*(?:"([^"]*)"|'([^']*)'|\\?([^\s;&|<>]+))/);
        if (match) heredoc = { delimiter: match[2] ?? match[3] ?? match[4], dash: match[1] === '-' };
        current += '<<';
        i += 1;
      }
    } else if (ch === '\n' && heredoc) {
      // The body of a heredoc is data: keep it, up to the delimiter line, in the current segment.
      const lines = command.slice(i + 1).split('\n');
      const end = lines.findIndex((line) => (heredoc.dash ? line.replace(/^\t+/, '') : line) === heredoc.delimiter);
      const body = end === -1 ? lines : lines.slice(0, end + 1);
      current += `\n${body.join('\n')}`;
      i += body.join('\n').length;
      heredoc = null;
    } else if (ch === ';' || ch === '\n' || ch === '|' || (ch === '&' && command[i + 1] === '&')) {
      if ((ch === '|' || ch === '&') && command[i + 1] === ch) i += 1;
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

const ASSIGNMENTS = /^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/;
const GH = /^gh(?:\s|$)/;

/** @returns {{ deny: boolean, reason?: string }} */
export function decide(command) {
  let afterCd = false;
  for (const segment of segments(command)) {
    const assignments = segment.match(ASSIGNMENTS)?.[0];
    const rest = assignments ? segment.slice(assignments.length) : segment;
    if (GH.test(rest)) {
      if (assignments && /(?:^|\s)PATH=/.test(assignments)) {
        return { deny: true, reason: `Run \`gh\` at the start of the command, without a PATH= prefix (gh is on the PATH): \`${rest}\`` };
      }
      if (afterCd) {
        return {
          deny: true,
          reason: `Run \`gh\` at the start of the command, not behind a \`cd\`: use \`${rest}\` from the repository directory, or add \`-R <owner>/<repo>\` to run it from anywhere.`,
        };
      }
    }
    if (/^cd(?:\s|$)/.test(rest)) afterCd = true;
  }
  return { deny: false };
}

function main() {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const command = input?.tool_input?.command;
    if (input?.tool_name !== 'Bash' || typeof command !== 'string') return;
    const { deny, reason } = decide(command);
    if (deny) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }),
      );
    }
  } catch {
    // Unreadable input: never deny.
  }
}

/** True when this module is the script being run, also through a symbolic link; false when argv[1] is missing or unreadable. */
export function isEntryPoint(argv1, moduleUrl) {
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) main();
