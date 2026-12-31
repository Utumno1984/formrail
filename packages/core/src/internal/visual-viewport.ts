/**
 * Keeps `--rop-vv-top` / `--rop-vv-h` and the pinch-zoom (`--rop-vv-scale`) on the node in sync with
 * `window.visualViewport`. In the capture phase: the panel has its new height before a focused Field inside measures
 * itself (`keyboard-inset.ts`), also when the panel's ref was attached again after the Field took the focus (an inline
 * `ref` of the consumer, on every render).
 */
export function trackVisualViewport(node: HTMLElement): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => undefined;
  const update = () => {
    node.style.setProperty('--rop-vv-top', `${vv.offsetTop}px`);
    node.style.setProperty('--rop-vv-h', `${vv.height}px`);
    node.style.setProperty('--rop-vv-scale', `${vv.scale}`);
  };
  update();
  vv.addEventListener('resize', update, true);
  vv.addEventListener('scroll', update, true);
  return () => {
    vv.removeEventListener('resize', update, true);
    vv.removeEventListener('scroll', update, true);
  };
}
