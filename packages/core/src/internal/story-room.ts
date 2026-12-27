import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * Story-only (not exported by the package): the width in px of the element that holds a story's table, to choose
 * the columns that fit in it. The room is the container's, not the window's: on a Docs page the preview is much
 * narrower than the window. Measured before the first paint, so no frame shows the columns of another width.
 *
 * Put the ref on a block element around the table: its width must not depend on the columns that are shown. Where a
 * vertical scrollbar takes space (Windows, Linux) its width is always left out, also when the table does not scroll:
 * a search can find more or fewer rows with one column more, so the bar itself must not decide the columns.
 */
export function useStoryRoom(): [ref: RefObject<HTMLDivElement | null>, room: number] {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const scrollbar = scrollbarWidth();
    const measure = () => setRoom(element.clientWidth - scrollbar);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, room];
}

/** Story-only: the width in px of the longest of these texts on one line, in the font of the tables. */
export function storyTextWidth(texts: readonly string[]): number {
  const probe = document.createElement('div');
  probe.className = 'font-rop-sans text-rop-body';
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
  probe.textContent = texts.join('\n');
  document.body.append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return Math.ceil(width);
}

/** The space a vertical scrollbar takes from its box: 0 where it is drawn over the content. */
function scrollbarWidth(): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:100px;height:100px;overflow-y:scroll';
  document.body.append(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width;
}
