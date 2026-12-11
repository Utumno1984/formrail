import { describe, expect, it } from 'vitest';
import { splitToFit } from './measured-overflow';

const line = (room: number, rest: Partial<Parameters<typeof splitToFit>[0]> = {}) => ({ widths: [100, 100, 100], more: 50, gap: 10, room, ...rest });
const order = [[2], [1], [0]];

describe('splitToFit', () => {
  it('keeps everything, with no trigger, when it fits exactly', () => {
    expect(splitToFit(line(320), { order })).toEqual([]);
  });

  it('less than a pixel over is rounding, more is not', () => {
    expect(splitToFit(line(319.5), { order })).toEqual([]);
    expect(splitToFit(line(319.4), { order })).toEqual([2]);
  });

  it('counts the trigger and its gap once something is in the menu', () => {
    expect(splitToFit(line(270), { order })).toEqual([2]); // 100 + 10 + 100 + 10 + 50
    expect(splitToFit(line(269), { order })).toEqual([1, 2]);
    expect(splitToFit(line(270, { gap: 11 }), { order })).toEqual([1, 2]);
  });

  it('a group goes together, and the groups in their order', () => {
    expect(splitToFit(line(319), { order: [[0, 1], [2]] })).toEqual([0, 1]);
  });

  it('what is out of the order never goes, even when it does not fit', () => {
    expect(splitToFit(line(10), { order: [[2]] })).toEqual([2]);
  });

  it('`always` goes at every width and brings the trigger', () => {
    expect(splitToFit(line(1000), { order, always: [0] })).toEqual([0]);
    expect(splitToFit(line(269), { order: [[2], [1]], always: [0] })).toEqual([0, 2]);
  });

  it('`max` caps what stays, however wide the line', () => {
    expect(splitToFit(line(1000), { order, max: 2 })).toEqual([2]);
    expect(splitToFit(line(1000), { order, max: 3 })).toEqual([]);
  });
});
