/**
 * The height, in px, of what answers to a pointer around the centre of `node`, near its start edge: a hit area can be taller
 * than the box. For `locator.evaluate`, so it uses nothing from outside. It walks by half pixels, and the first point that no
 * longer answers is up to half a pixel past the edge: an area of 24px reads 24 or 24.5, one of 23px reads 23 or 23.5
 * (half a pixel less in Firefox when the centre is at a fraction of a pixel).
 */
export const hitHeight = (node: Element): number => {
  const r = node.getBoundingClientRect();
  const answers = (y: number) => node.contains(document.elementFromPoint(r.left + 3, (r.top + r.bottom) / 2 + y));
  let [up, down] = [0, 0];
  while (up < 80 && answers(-up - 0.5)) up += 0.5;
  while (down < 80 && answers(down + 0.5)) down += 0.5;
  return up + down + 0.5;
};
