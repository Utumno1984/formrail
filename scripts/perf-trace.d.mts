// Types of scripts/perf-trace.mjs for the e2e TypeScript (e2e/perf-trace/).
export interface VerdictEntry {
  gesture: string;
  lines: string[];
  overrun: number | null;
}
export interface Verdict {
  version: 1;
  ok: boolean;
  overBudget: VerdictEntry[];
}
export type DiagnosisPlan =
  | { kind: 'clean' }
  | { kind: 'no-verdict' }
  | { kind: 'empty'; ok: boolean }
  | { kind: 'trace'; traced: VerdictEntry[]; skipped: VerdictEntry[] };
export interface TraceAnalysis {
  problems: string[];
  frameUrl?: string | null;
  profiles?: number;
  chunks?: number;
  inputs?: string[];
  loadEvents?: number;
}

export const TRACE_LIMIT: number;
export const MB: number;
export const TRACE_MAX_BYTES: number;
export const GESTURE_CAP_MS: number;
export const FIXED_GESTURES: number;
export const STEP_START_ALLOWANCE_MS: number;
export const TRACE_CATEGORIES: string[];
export const SUMMARY_HEADER: string[];
export const summaryLine: {
  kept: (entry: VerdictEntry, bytes: number) => string;
  dropped: (entry: VerdictEntry, bytes: number) => string;
  failed: (entry: VerdictEntry, error: unknown) => string;
  skipped: (entry: VerdictEntry) => string;
  clean: string;
  noVerdict: string;
  emptyAfterFailure: string;
};
export function validateVerdict(verdict: unknown, path: string): Verdict;
export function chooseGestures(overBudget: VerdictEntry[]): { traced: VerdictEntry[]; skipped: VerdictEntry[] };
export function diagnosisPlan(env?: Record<string, string | undefined>): DiagnosisPlan;
export function tooBig(bytes: number): boolean;
export function settleTrace(file: string): { bytes: number; kept: boolean };
export function summaryAppender(env?: Record<string, string | undefined>): (line: string) => void;
export function runDiagnosis(
  plan: DiagnosisPlan,
  options: {
    dir: string;
    trace: (gesture: string, file: string) => Promise<void>;
    append: (line: string) => void;
    profile?: (file: string) => string[];
  },
): Promise<void>;
export function analyseTrace(trace: unknown): TraceAnalysis;
export function assertDevtoolsTrace(trace: unknown, file: string): void;
export function selfTest(
  trace: (gesture: string, file: string) => Promise<void>,
  gesture?: string,
): Promise<{ dir: string; file: string; bytes: number; analysis: TraceAnalysis }>;
