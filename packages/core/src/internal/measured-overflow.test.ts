import { describe, expect, it } from 'vitest';
import { leastRoom, splitToFit, splitWithSlack } from './measured-overflow';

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
    // More than that never go: as few as the rules allow.
    expect(splitToFit(line(1000), { order: [[2]], max: 1 })).toEqual([2]);
  });
});

describe('splitWithSlack', () => {
  // 320 for the three items, 270 for two and the trigger, 160 for one and the trigger.
  const split = (room: number, before?: readonly number[]) => splitWithSlack(line(room), { order }, 8, before);

  it('an item comes back, or is there from the start, with 8px to spare, not with 7', () => {
    expect(split(327, [2])).toEqual([2]);
    expect(split(328, [2])).toEqual([]);
    expect([split(327), split(328)]).toEqual([[2], []]);
    expect(split(277, [1, 2])).toEqual([1, 2]);
    expect(split(278, [1, 2])).toEqual([2]);
    // Nor when it is hardly wider than the trigger: 272 with it, 270 without.
    expect(splitWithSlack(line(275, { widths: [100, 100, 52] }), { order }, 8, [2])).toEqual([2]);
  });

  it('an item on the line stays there down to the last pixel', () => {
    expect(split(320, [])).toEqual([]);
    expect(split(319, [])).toEqual([2]);
    expect(split(270, [])).toEqual([2]);
    expect(split(269, [])).toEqual([1, 2]);
  });

  it('at every width, a room that shrinks and comes back by less than 8px settles after one change', () => {
    for (let room = 150; room <= 340; room += 1) {
      const narrow = split(room - 7, split(room));
      expect(split(room - 7, split(room, narrow))).toEqual(narrow);
    }
  });

  it('the split there was before is kept only while its line fits', () => {
    // 140 for the two items, 160 for the first and the trigger, 50 for the trigger.
    const uneven = (room: number, before: readonly number[]) => splitWithSlack({ widths: [100, 30], more: 50, gap: 10, room }, { order: [[1], [0]] }, 8, before);
    expect(uneven(145, [1])).toEqual([0, 1]);
    expect(uneven(148, [1])).toEqual([]);
    expect(uneven(145, [])).toEqual([]);
  });

  it('with no slack, the split that fits, whatever was before', () => {
    for (const before of [undefined, [], [2], [1, 2], [0, 1, 2]]) {
      for (const room of [50, 160, 269, 270, 319, 320]) expect(splitWithSlack(line(room), { order }, 0, before)).toEqual(splitToFit(line(room), { order }));
    }
  });
});

describe('leastRoom', () => {
  const widths = line(0);

  it('what never goes, and the trigger', () => {
    expect(leastRoom(widths, { order })).toBe(50);
    expect(leastRoom(widths, { order: [[2]] })).toBe(270); // 100 + 10 + 100 + 10 + 50
    expect(leastRoom(widths, { order: [[2]], always: [1] })).toBe(160);
  });

  it('with nothing that can go, the whole line', () => {
    expect(leastRoom(widths, { order: [] })).toBe(320);
  });

  it('a trigger wider than what it takes away: the line without it', () => {
    expect(leastRoom({ ...widths, more: 400 }, { order })).toBe(320);
    expect(leastRoom({ ...widths, more: 400 }, { order, max: 2 })).toBe(400); // not a line `max` allows
  });

  it.each([order, [[2]], [], [[0, 1], [2]]])('in that room the line fits, in less it does not (%j)', (...groups) => {
    for (const more of [50, 400]) {
      const rules = { order: groups as number[][] };
      const least = leastRoom({ ...widths, more }, rules);
      const used = (room: number) => {
        const inMenu = splitToFit({ ...widths, more, room }, rules);
        return (3 - inMenu.length) * 110 + (inMenu.length > 0 ? more + 10 : 0) - 10;
      };
      expect(used(least)).toBeLessThanOrEqual(least);
      expect(used(least - 1)).toBeGreaterThan(least - 1);
    }
  });
});
