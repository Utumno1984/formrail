/**
 * For a 24px button (`Button` of size `icon-xs`) that closes a strip or a toast: under a coarse pointer it answers in a
 * 44 x 44 px box around it, and nothing is drawn or moved. The box is 2px nearer to the top and to the text than the centre
 * of the button: it ends inside the padding and the border of its container, so it takes no tap from the page around it.
 * A button that is already larger (a root font size of 200%) keeps its own size.
 */
export const CLOSE_TOUCH_AREA =
  'pointer-coarse:relative pointer-coarse:after:absolute ' +
  'pointer-coarse:after:top-[min(0px,calc((100%-46px)/2))] pointer-coarse:after:bottom-[min(0px,calc((100%-42px)/2))] ' +
  "pointer-coarse:after:start-[min(0px,calc((100%-46px)/2))] pointer-coarse:after:end-[min(0px,calc((100%-42px)/2))] pointer-coarse:after:content-['']";
