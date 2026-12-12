// Types for `production-diagnostics.mjs`, so a TypeScript test can import the same helpers as the gate (#687, #1039).
export declare const LIBRARY_NAME: RegExp;
export declare function stripSpecifiers(code: string): string;
export declare function occurrences(code: string): number;
export declare function firstExcerpt(code: string): string;
export declare const namespaceEntry: (file: string) => string;
export declare const requireEntry: (file: string) => string;
export declare function bundleWithEsbuild(
  entryCode: string,
  options?: { nodeEnv?: string; format?: "esm" | "cjs" | "iife" },
): Promise<string>;
export declare function bundleWithVite(
  entryCode: string,
  options?: { nodeEnv?: string },
): Promise<string>;
