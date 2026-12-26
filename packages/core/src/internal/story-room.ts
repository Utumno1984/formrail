import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * Story-only (not exported by the package): the width in px of the element that holds a story's table, to choose
 * the columns that fit in it. The room is the container's, not the window's: on a Docs page the preview is much
 * narrower than the window. Measured before the first paint, so no frame shows the columns of another width.
 *
 * Put the ref on a block element around the table: its width must not depend on the columns that are shown. What is
 * measured is the box the table scrolls in, without its vertical scrollbar where that takes space (Windows, Linux).
 */
export function useStoryRoom(): [ref: RefObject<HTMLDivElement | null>, room: number] {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const box = element.querySelector('table')?.parentElement ?? element;
    const measure = () => setRoom(box.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, room];
}
