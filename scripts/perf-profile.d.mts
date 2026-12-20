// Types of scripts/perf-profile.mjs for the e2e TypeScript (e2e/perf-trace/).
export interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
  columnNumber: number;
  scriptId?: string | number;
}
export interface ResolvedFrame {
  name: string;
  file: string;
  line: number;
  /** False for a frame with no script (the VM's own frames, native code): on neither side of the mapped share. */
  script: boolean;
  mapped: boolean;
  source?: string;
}
export interface ProfileEntry {
  ms: number;
  samples: number;
}
/** `reason` when no list is printed; otherwise the totals and the top functions and files. */
export interface SelfTimeProfile {
  reason?: string;
  samples?: number;
  totalMs?: number;
  mappedShare?: number;
  functions?: (ProfileEntry & { name: string; file: string; line: number })[];
  files?: (ProfileEntry & { file: string })[];
}

export const MARK_START: string;
export const MARK_END: string;
export const MIN_SAMPLES: number;
export const INJECTED: string;
export const MIN_MAPPED_SHARE: number;
export const TOP_FUNCTIONS: number;
export const TOP_FILES: number;
export function frameResolver(staticDir: string): (frame: CallFrame) => ResolvedFrame;
export function selfTimeProfile(trace: unknown, resolve: (frame: CallFrame) => ResolvedFrame): SelfTimeProfile;
export function profileLines(profile: SelfTimeProfile): string[];
export function traceProfileLines(file: string, resolve: (frame: CallFrame) => ResolvedFrame): string[];
/** The main thread of the renderer of the story frame, or null. */
export function measuredThread(events: unknown[]): { pid: number; tid: number } | null;
/** The ts of the first start mark and of the first end mark after it on `thread`, or null. */
export function markWindow(events: unknown[], thread: { pid: number; tid: number }): { start: number; end: number } | null;
