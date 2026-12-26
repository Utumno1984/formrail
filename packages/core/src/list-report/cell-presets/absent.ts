/** No value for every cell preset (spec §1.13.1, level 2): `0`, `false`, `0n` and `''` are values. */
export const isAbsent = (value: unknown): value is null | undefined => value === null || value === undefined;
