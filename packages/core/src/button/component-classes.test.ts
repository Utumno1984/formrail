// @vitest-environment node
import { describe, expect, it } from 'vitest';
import controlsCss from '../styles/controls.css?raw';
import buttonSource from './Button.tsx?raw';
import checkboxSource from '../checkbox/Checkbox.tsx?raw';
import listStylesSource from '../list-report/list-report-table-styles.ts?raw';
import scrollEdgesSource from '../internal/scroll-edges.tsx?raw';
import objectPageStylesSource from '../object-page/object-page-styles.ts?raw';

// The component classes of Button and Checkbox (#1112, part 6b) hold, through `@apply`, exactly the state and variant
// utilities the two components listed before: a change of one of them is a change of the look, made here on purpose.
// The computed styles are compared by e2e/button-checkbox-style-parity.spec.ts.

const css = controlsCss.replace(/\/\*[\s\S]*?\*\//g, '');
const classes = new Map([...css.matchAll(/@utility ([\w-]+) \{\s*@apply ([^;]+);\s*\}/g)].map((m) => [m[1]!, m[2]!.trim().split(/\s+/)]));

const HOVER = 'not-disabled:not-aria-disabled:rop-hover';
const ACTIVE = 'not-disabled:not-aria-disabled:active';
const ON = 'not-forced-colors:not-disabled:not-aria-readonly';
const expected: Record<string, string> = {
  'rop-btn':
    'supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] ' +
    'supports-[max-width:stretch]:[--rop-fill-max-w:stretch] disabled:cursor-not-allowed aria-disabled:cursor-not-allowed ' +
    'disabled:text-rop-disabled-content forced-colors:disabled:text-[GrayText]',
  'rop-btn-primary': `${HOVER}:bg-rop-primary-hover ${ACTIVE}:bg-rop-primary-active disabled:bg-rop-disabled-surface`,
  'rop-btn-secondary': `${HOVER}:bg-rop-surface-subtle ${ACTIVE}:bg-rop-surface-pressed`,
  'rop-btn-ghost': `${HOVER}:bg-rop-surface-subtle`,
  'rop-btn-danger': `${HOVER}:bg-rop-error-hover ${ACTIVE}:bg-rop-error-active disabled:bg-rop-disabled-surface`,
  // Part 6c: the focus line of the pressed plate is `!important` in forced colours, as in the focus classes, so that
  // `Highlight` wins over a consumer focus colour.
  'rop-btn-plate':
    'rop-pressed:bg-current rop-pressed:[-webkit-text-fill-color:var(--color-rop-surface)] rop-pressed:[&_svg]:text-rop-surface ' +
    'rop-pressed:focus-visible:[outline-color:var(--color-rop-surface)] ' +
    'supports-[forced-color-adjust:none]:forced-colors:rop-pressed:forced-color-adjust-none forced-colors:rop-pressed:bg-[ButtonText] forced-colors:rop-pressed:[-webkit-text-fill-color:ButtonFace] ' +
    'forced-colors:rop-pressed:[&_svg]:text-[ButtonFace] forced-colors:rop-pressed:focus-visible:[outline-color:Highlight]! ' +
    'motion-safe:[transition-property:background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] motion-safe:ease-[var(--motion-rop-feedback-easing)]',
  // A toggle that is on (#1116): the plate in `rop-toggled`, with a hover of its own and the border in forced colours.
  'rop-btn-toggle':
    'rop-toggled:bg-current rop-toggled:not-forced-colors:not-aria-disabled:rop-hover:bg-[color-mix(in_srgb,currentColor_80%,var(--color-rop-text))] rop-toggled:not-forced-colors:not-aria-disabled:rop-hover:border-transparent ' +
    'rop-toggled:[-webkit-text-fill-color:var(--color-rop-surface)] rop-toggled:[&_svg]:text-rop-surface rop-toggled:focus-visible:[outline-color:var(--color-rop-surface)] rop-toggled:focus-visible:no-underline ' +
    'supports-[forced-color-adjust:none]:forced-colors:rop-toggled:forced-color-adjust-none forced-colors:rop-toggled:border-[ButtonText] forced-colors:rop-toggled:bg-[ButtonText] ' +
    'forced-colors:rop-toggled:[-webkit-text-fill-color:ButtonFace] forced-colors:rop-toggled:[&_svg]:text-[ButtonFace] forced-colors:rop-toggled:focus-visible:[outline-color:ButtonFace]! ' +
    'motion-safe:[transition-property:background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] motion-safe:ease-[var(--motion-rop-feedback-easing)]',
  'rop-btn-toggle-primary': 'rop-toggled:bg-rop-primary-active',
  'rop-btn-toggle-danger': 'rop-toggled:bg-rop-error-active',
  // The compact form of `labelDisplay="auto"` (#1117).
  'rop-btn-auto':
    'rop-compact:[--rop-label-hidden:1] rop-compact:[:where(&)]:h-[calc(max(--spacing(5),var(--text-rop-label--line-height))+var(--rop-btn-pad))] ' +
    'rop-compact:[&&]:aspect-square rop-compact:[&&]:w-min rop-compact:[&&]:min-w-0 rop-compact:[&&&&]:flex-none ' +
    'rop-compact:[&&]:justify-center rop-compact:[&&]:gap-0 rop-compact:[&&]:p-0 ' +
    'rop-compact:[&&>span]:me-[-1px] rop-compact:[&&>span]:size-px rop-compact:[&&>span]:min-h-0 rop-compact:[&&>span]:overflow-hidden ' +
    'rop-compact:[&&>span]:whitespace-nowrap rop-compact:[&&>span]:[clip-path:inset(50%)] rop-compact:[&&>span~*]:hidden',
  'rop-btn-ghost-inline-pressed': `${ACTIVE}:bg-rop-surface-pressed ${ACTIVE}:text-rop-primary-text-active`,
  'rop-btn-unavailable': 'aria-disabled:text-rop-disabled-content forced-colors:aria-disabled:text-[GrayText] forced-colors:aria-disabled:border-[GrayText]',
  'rop-btn-unavailable-fill': 'aria-disabled:bg-rop-disabled-surface',
  'rop-checkbox-row':
    'inline-flex max-w-full min-w-0 cursor-pointer items-start gap-1 font-rop-sans text-rop-body text-rop-text ' +
    'has-[:disabled]:cursor-not-allowed has-[:disabled]:text-rop-disabled-content forced-colors:has-[:disabled]:text-[GrayText] ' +
    'has-[[aria-readonly=true]]:cursor-not-allowed',
  'rop-checkbox-cell': 'w-6 py-0.5 text-center',
  'rop-checkbox':
    `${ON}:not-aria-invalid:checked:bg-rop-primary ${ON}:not-aria-invalid:indeterminate:bg-rop-primary ` +
    `${ON}:aria-invalid:checked:bg-rop-error ${ON}:aria-invalid:indeterminate:bg-rop-error ` +
    'not-forced-colors:disabled:border-rop-disabled-content not-forced-colors:disabled:bg-rop-disabled-surface ' +
    'aria-readonly:border-dashed not-forced-colors:aria-readonly:bg-rop-readonly-surface ' +
    'disabled:cursor-not-allowed aria-readonly:cursor-not-allowed ' +
    'not-checked:not-indeterminate:not-disabled:not-aria-readonly:group-rop-hover/row:bg-rop-surface-subtle ' +
    'not-checked:not-indeterminate:not-disabled:not-aria-readonly:group-active/row:bg-rop-surface-pressed ' +
    `${ON}:not-aria-invalid:checked:group-rop-hover/row:bg-rop-primary-hover ${ON}:not-aria-invalid:indeterminate:group-rop-hover/row:bg-rop-primary-hover ` +
    `${ON}:not-aria-invalid:checked:group-active/row:bg-rop-primary-active ${ON}:not-aria-invalid:indeterminate:group-active/row:bg-rop-primary-active ` +
    `${ON}:aria-invalid:checked:group-rop-hover/row:bg-rop-error-hover ${ON}:aria-invalid:indeterminate:group-rop-hover/row:bg-rop-error-hover ` +
    `${ON}:aria-invalid:checked:group-active/row:bg-rop-error-active ${ON}:aria-invalid:indeterminate:group-active/row:bg-rop-error-active ` +
    'motion-safe:[transition-property:background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] motion-safe:ease-[var(--motion-rop-feedback-easing)] ' +
    'forced-colors:not-disabled:checked:bg-[Highlight] forced-colors:not-disabled:indeterminate:bg-[Highlight] ' +
    'forced-colors:disabled:border-[GrayText]',
  'rop-checkbox-mark':
    'pointer-events-none absolute inset-0 m-auto hidden h-3 w-3 text-rop-primary-contrast ' +
    'not-forced-colors:peer-aria-readonly:text-rop-readonly-indicator not-forced-colors:peer-disabled:text-rop-disabled-content ' +
    'forced-colors:text-[HighlightText] forced-colors:peer-disabled:text-[GrayText]',
  'rop-checkbox-check': 'peer-[:checked:not(:indeterminate)]:block',
  'rop-checkbox-dash': 'peer-indeterminate:block',
  // The List Report cells (#1112, part 6c): the state utilities of a selectable row and a node cell (a sort button is in the head, not in a row,
  // and its tints keep their core-style-guard baseline in list-report-table-styles.ts).
  'rop-list-row-select':
    'rop-hover:bg-rop-surface-subtle active:bg-rop-surface-subtle ' +
    'data-selected:bg-rop-primary-subtle data-selected:rop-hover:bg-rop-primary-subtle-hover data-selected:active:bg-rop-primary-subtle-hover',
  'rop-list-node': 'has-[label>:only-child_input:focus-visible]:overflow-visible',
  'rop-op-frame': 'relative flex flex-col after:pointer-events-none after:absolute after:inset-0 after:z-rop-sticky',
  // The Object Page header (#1185): its pinned, condensed and phone rules, and the title of a section.
  'rop-op-header':
    'data-object-page-pinned:sticky data-object-page-pinned:top-[calc(-1.5rem-var(--rop-object-page-header-away,0px))] ' +
    'data-object-page-pinned:z-rop-sticky print:static! data-object-page-edge:after:absolute ' +
    'data-object-page-edge:after:inset-x-0 data-object-page-edge:after:bottom-0 data-object-page-edge:after:border-b ' +
    'data-object-page-edge:after:border-rop-border print:after:hidden! not-print:data-object-page-condensed:grid ' +
    'not-print:data-object-page-condensed:h-(--rop-object-page-header-reserved) ' +
    'not-print:data-object-page-condensed:grid-cols-[minmax(0,1fr)_fit-content(50%)] ' +
    'not-print:data-object-page-condensed:items-stretch [&:has(>*+:not(:empty))]:[--rop-object-page-header-lead:--spacing(1)] ' +
    '[&:has(.rop-op-actions)]:[container:rop-op-header/inline-size] ' +
    '[&:has(.rop-op-actions)]:[contain-intrinsic-inline-size:calc(100vw-2rem)] ' +
    'sm:[&:has(.rop-op-actions)]:[contain-intrinsic-inline-size:calc(100vw-3rem)] ' +
    '[&:has(.rop-op-actions)]:[--rop-object-page-header-gap:0.75rem] ' +
    'sm:[&:has(.rop-op-actions)]:[--rop-object-page-header-gap:1rem] ' +
    '[&:has(.rop-op-actions)]:[--rop-object-page-header-rows:calc((var(--rop-object-page-header-cap,0px)-4.25rem-16px)*9999)] ' +
    '[&:has(.rop-op-actions)]:[--rop-object-page-title-least:calc(5rem+clamp(0px,var(--rop-object-page-header-rows),3.5rem))] ' +
    '[&:has(.rop-op-actions):has(.rop-op-header-lead)]:[--rop-object-page-title-least:calc(7rem+clamp(0px,var(--rop-object-page-header-rows),3.5rem))] ' +
    '[&:has(.rop-op-actions)]:[--rop-object-page-actions-ask:calc(max(var(--rop-overflow-least,0px),min(var(--rop-object-page-actions-line,0px),var(--rop-object-page-header-rows)))+var(--rop-object-page-header-gap))] ' +
    '[&:has(.rop-op-actions)]:[--rop-object-page-header-line:100cqi] ' +
    '[&:has(.rop-op-actions)]:[--rop-object-page-title-ask:min(100cqi-1px,max(var(--rop-object-page-title-least)-3rem+clamp(0px,var(--rop-object-page-header-rows),2rem),min(var(--rop-object-page-title-least),100cqi-var(--rop-object-page-actions-ask)),min((16rem-100cqi)*9999,var(--rop-object-page-header-rows))))] ' +
    'sm:[&:has(.rop-op-actions):has(.rop-op-header-lead)]:[--rop-object-page-title-pad:2rem] ' +
    'max-sm:[&:has(.rop-op-actions)]:[--rop-object-page-subtitle-least:0px] ' +
    'max-sm:[&:has(.rop-op-actions)]:[--rop-object-page-subtitle-air:max(0px,20px-1rem)] ' +
    'max-sm:[&:has(.rop-op-actions)]:[--rop-object-page-beside:calc(100cqi-var(--rop-object-page-actions-line,0px)-var(--rop-object-page-header-gap))] ' +
    'not-print:data-object-page-condensed:[&:has(.rop-op-actions)]:gap-x-0 ' +
    'not-print:data-object-page-condensed:[&:has(.rop-op-actions)]:grid-cols-[minmax(max-content,1fr)_minmax(1px,auto)]',
  'rop-op-header-identity':
    'flex-[9999_1_content] max-sm:w-full max-sm:[&:has(+*_[data-rop-overflow-more]:only-child)>:first-child]:min-w-full ' +
    'max-sm:[&:has(+*_[data-rop-overflow-more]:only-child)>:first-child]:max-w-[max(8rem,(16rem-100cqi)*9999)] ' +
    'sm:flex-[1_1_16rem] not-print:[&:is([data-object-page-condensed]_*)]:pb-0 ' +
    'not-print:[&:is([data-object-page-condensed]_*):not(:has(+:not(:empty)))]:col-span-full ' +
    'not-print:[&:is([data-object-page-condensed]_*):has(+*_.rop-op-actions)]:min-w-[clamp(0px,(100%-100cqi+var(--rop-object-page-actions-ask)-0.1px)*9999,100cqi)] ' +
    'max-sm:not-print:[&:is([data-object-page-condensed]_*):has(+*_.rop-op-actions)>:first-child]:min-w-full ' +
    'not-print:[&:is([data-object-page-condensed]_*):has(+*_.rop-op-actions)>:first-child]:max-w-[calc(min(var(--rop-object-page-title-ask),max(1px,(var(--rop-object-page-header-row,99rem)-2rem-16px)*9999))-var(--rop-object-page-title-pad,0px))]! ' +
    'sm:[&:has(>*>.rop-op-header-lead)]:basis-88 sm:[&:has(+*_.rop-op-actions)]:basis-[content]! ' +
    'sm:[&:has(+*_.rop-op-actions)>*]:min-w-full ' +
    'sm:[&:has(+*_.rop-op-actions)>*]:max-w-[max(16rem,(var(--rop-object-page-actions-all,0px)+17rem-100cqi)*9999)] ' +
    'sm:[&:has(>*>.rop-op-header-lead):has(+*_.rop-op-actions)>*]:box-content! ' +
    'sm:[&:has(>*>.rop-op-header-lead):has(+*_.rop-op-actions)>*]:min-w-[calc(100%-2rem)] ' +
    'sm:[&:has(>*>.rop-op-header-lead):has(+*_.rop-op-actions)>*]:max-w-[max(20rem,(var(--rop-object-page-actions-all,0px)+23rem-100cqi)*9999)]',
  'rop-op-header-row':
    'max-sm:pt-(--rop-object-page-header-lead,0px) max-sm:not-print:[&:is([data-object-page-condensed]>*>*)]:pt-0 ' +
    'not-print:max-sm:[&:is([data-object-page-condensed]_*)]:min-h-7 [&:is([data-object-page-pinned]>*>*)]:sticky ' +
    '[&:is([data-object-page-pinned]>*>*)]:-top-2 [&:is([data-object-page-pinned]>*>*)]:z-rop-sticky print:static! ' +
    '[&:is([data-object-page-pinned]>*>*)]:before:absolute [&:is([data-object-page-pinned]>*>*)]:before:inset-x-0 ' +
    'max-sm:[&:is([data-object-page-pinned]>*>*)]:before:end-[calc(100%-var(--rop-object-page-header-line,100%))] ' +
    '[&:is([data-object-page-pinned]>*>*)]:before:-top-4 [&:is([data-object-page-pinned]>*>*)]:before:-bottom-1 ' +
    '[&:is([data-object-page-pinned]>*>*)]:before:-z-rop-sticky [&:is([data-object-page-pinned]>*>*)]:before:bg-rop-surface ' +
    'print:before:hidden! not-print:[&:is([data-object-page-condensed]_*)]:h-[var(--rop-object-page-header-row,min-content)] ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:flex-nowrap sm:not-print:[&:has(>.rop-op-header-lead)]:ps-8 ' +
    'max-sm:not-print:[&:is([data-object-page-condensed]_*):has(>.rop-op-header-lead)]:ps-8 ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:pb-[clamp(0px,(100%-100cqi+var(--rop-object-page-actions-ask,0px)-0.1px)*9999,var(--rop-object-page-header-row,0px)-1.75rem)]',
  'rop-op-header-title':
    'max-sm:[&:is(h1)]:text-rop-title-md ' +
    'max-sm:not-print:[&:is([data-object-page-condensed]_*)]:text-rop-title-sm ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:truncate ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:pointer-events-none ' +
    'not-print:[&:is([data-object-page-condensed]_*)_:is(a,button,input,select,textarea,summary,[tabindex])]:pointer-events-auto ' +
    'max-sm:not-print:[&:is(.rop-op-header-lead>*):not([data-object-page-condensed]_*,:has(>:not(svg,img,br,wbr)))]:indent-8 ' +
    'max-sm:not-print:[&:is(.rop-op-header-lead>*):has(>:not(svg,img,br,wbr)):not([data-object-page-condensed]_*)]:ps-9 ' +
    'max-sm:[&:is(.rop-op-header-lead>*):not([data-object-page-condensed]_*)_:is(a,button,input,select,textarea,summary,[tabindex])]:relative',
  'rop-op-header-lead':
    'relative box-content -m-1 flex min-w-0 p-1 not-print:[&:is([data-object-page-condensed]_*)]:min-h-7 ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:items-center ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:pointer-events-none',
  'rop-op-header-back':
    'pointer-events-auto absolute -start-9 max-sm:[&:not([data-object-page-condensed]_*)]:-start-1 top-0.5 m-0 ' +
    'flex size-9 cursor-pointer items-center justify-center rounded-rop-md border-0 bg-transparent p-0 ' +
    'text-rop-text no-underline active:bg-rop-surface-pressed after:absolute after:-inset-1 ' +
    'max-sm:[&:not([data-object-page-condensed]_*)]:after:top-[calc(-0.25rem-var(--rop-object-page-header-lead,0px))] ' +
    'max-sm:[&:not([data-object-page-condensed]_*)]:after:bottom-[calc(-0.25rem+var(--rop-object-page-header-lead,0px))] max-sm:top-0 ' +
    '[&:has(+h2)]:top-0 [&:has(+:is(h3,h4))]:-top-0.5 ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:inset-y-0 ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:my-auto [&>svg]:size-5 ' +
    '[&:is([dir=rtl]_*):not([dir=rtl]_[dir=ltr]_*)>svg]:[transform:scaleX(-1)] print:hidden ' +
    'motion-safe:[transition-property:background-color] ' +
    'motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
    'motion-safe:ease-[var(--motion-rop-feedback-easing)]',
  'rop-op-header-top':
    'absolute -inset-y-2 -start-1 end-0 -z-rop-sticky m-0 cursor-pointer rounded-rop-sm border-0 ' +
    'bg-transparent p-0 [.rop-op-header-lead~&]:start-7 ' +
    'not-print:[&:is([data-object-page-condensed]_*,:focus)]:block!',
  'rop-op-header-status':
    'max-sm:[&:is([data-object-page-condensed=row]_*)]:-ms-3 max-sm:[&:is([data-object-page-condensed=row]_*)]:w-0 ' +
    "not-print:max-sm:[&:is([data-object-page-condensed='']_*):not(:focus-within,:has(:is([aria-haspopup],[role=combobox])[aria-expanded=true]))]:sr-only " +
    'not-print:[&:is([data-object-page-condensed]_*)]:max-w-[max(50%,100%-5.75rem)] ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:shrink-0 not-print:[&:is([data-object-page-condensed]_*)]:truncate',
  'rop-op-header-subtitle':
    'max-sm:[&:is(:has(.rop-op-actions)>*>*)]:w-fit ' +
    'max-sm:[&:is(:has(.rop-op-actions)>*>*)]:min-w-[clamp(0px,(100%-100cqi+1px)*9999,100cqi+1px)] ' +
    'max-sm:max-w-[var(--rop-object-page-header-line,100%)] max-sm:me-[calc(-1*var(--rop-object-page-header-line,0px))]! ' +
    'max-sm:[&:not(:has(*))]:me-[calc(-1*var(--rop-object-page-header-line,20rem))]! max-sm:before:block ' +
    'max-sm:before:w-[var(--rop-object-page-subtitle-least,12rem)] ' +
    'max-sm:before:pt-[clamp(0px,min(100%-var(--rop-object-page-beside,0px)-0.5px,100cqi+0.5px-100%)*9999,var(--rop-object-page-subtitle-air,0px))] ' +
    "max-sm:before:max-w-full max-sm:before:content-[''] " +
    'max-sm:[&:not(:has(*))]:before:w-[var(--rop-object-page-subtitle-least,32rem)] ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:absolute not-print:[&:is([data-object-page-condensed]_*)]:inset-x-4 ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:me-0! not-print:[&:is([data-object-page-condensed]_*)]:top-0 ' +
    'sm:not-print:[&:is(:has(>.rop-op-header-lead)+*)]:ms-8!',
  'rop-op-header-actions':
    'empty:hidden flex-[1_0_auto] max-w-full self-start! h-auto! min-h-0! ' +
    'max-sm:[&>:not(hr,[role=separator],[aria-hidden=true],:is([aria-label],[aria-labelledby]):has(>svg,>img):not(:has(>:not(svg,img,[hidden]))))]:grow ' +
    'sm:ml-auto sm:flex-none [&:is([data-object-page-pinned]>*)]:sticky [&:is([data-object-page-pinned]>*)]:-top-2 ' +
    'max-sm:[&:is([data-object-page-pinned]>*):has(.rop-op-actions)]:z-rop-sticky print:static! ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:-top-3! not-print:[&:is([data-object-page-condensed]_*)]:box-content ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:h-[var(--rop-object-page-header-row,min-content)]! ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:-m-1 not-print:[&:is([data-object-page-condensed]_*)]:max-w-none ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:flex-nowrap ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:overflow-x-auto ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:overflow-y-hidden not-print:[&:is([data-object-page-condensed]_*)]:p-1 ' +
    'not-print:[&:is([data-object-page-condensed]_*)>*]:shrink-0 not-print:[&:is([data-object-page-condensed]_*)>*]:min-w-min ' +
    'not-print:[&:is([data-object-page-condensed]_*)>*]:[overflow-wrap:break-word] ' +
    'not-print:[&:is([data-object-page-condensed]_*):has(.rop-op-actions)]:pointer-events-none ' +
    'not-print:[&:is([data-object-page-condensed]_*):has(.rop-op-actions)]:z-rop-sticky ' +
    'not-print:[&:is([data-object-page-condensed]_*):has(.rop-op-actions)]:ms-[max(clamp(100%-100cqi-0.25rem,(100%-var(--rop-object-page-actions-ask)+0.1px)*9999,var(--rop-object-page-header-gap)-0.25rem),var(--rop-object-page-header-gap)-0.25rem-100%*9999)]',
  'rop-op-actions':
    'pointer-events-auto [&>button]:pointer-events-auto sm:[&:not([data-object-page-condensed]_*)]:w-auto min-w-0! grow-0! ' +
    'shrink! items-stretch! justify-end [&:has(>:nth-child(3))]:flex-wrap! [&>button]:relative [&>button]:min-h-0! ' +
    '[&>button]:min-w-min! [&>button]:whitespace-normal! [&>button]:[overflow-wrap:var(--rop-overflow-wrap,anywhere)] ' +
    '[&>button:not([data-rop-overflow-more])]:shrink ' +
    '[&>button:not([data-rop-overflow-more])]:px-[clamp(0.25rem,(100cqi-var(--rop-overflow-least,0px)-1px)/2+0.875rem,0.875rem)] ' +
    'max-sm:[&>button:not([data-rop-overflow-more])]:grow pointer-coarse:[&>button]:after:absolute ' +
    'pointer-coarse:[&>button]:after:-inset-[5px] [&>[data-rop-overflow-more]]:h-auto ' +
    '[&>[data-rop-overflow-more]]:min-h-[calc(--spacing(5)+16px)]! [&>[data-rop-overflow-more]]:w-[calc(--spacing(5)+16px)] ' +
    '[&>[data-rop-overflow-more]>svg]:size-6 print:[&>[data-rop-overflow-more]]:hidden ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:pt-[clamp(0px,(100%-100cqi+2px)*9999,2rem)] ' +
    'not-print:[&:is([data-object-page-condensed]_*)]:pointer-events-none',
  'rop-op-header-share':
    'invisible absolute start-0 top-0 h-0 w-[calc((100%-2rem)*0.4)] sm:w-[calc((100%-3rem)*0.4)]',
  'rop-op-footer-actions':
    'box-content flex min-w-0 flex-wrap items-center gap-2 py-1.5 ' +
    'max-sm:min-h-[calc(var(--rop-object-page-footer-height)-0.75rem)] max-sm:shrink-0 max-sm:[&>*]:min-w-fit max-sm:[&>:not(hr,[role=separator],[aria-hidden=true],:is([aria-label],[aria-labelledby]):has(>svg,>img):not(:has(>:not(svg,img,[hidden]))))]:flex-1 sm:ms-auto sm:justify-end sm:[&>*]:min-w-0 ' +
    'sm:[&>:is(.w-full,.\\!w-full,.w-full\\!)]:basis-[max-content]',
  'rop-op-footer-message':
    'sm:flex-auto sm:[&:has(>button)]:basis-68 ' +
    'sm:[&:not(:has(>button))>*]:min-w-full sm:[&:not(:has(>button))>*]:max-w-68',
  'rop-op-section-title': 'max-sm:[&:is(h2)]:text-rop-title-sm',
  // A list that scrolls sideways, of Tabs and of the Anchor Bar (#1188): its line and its edge indicators.
  'rop-scroll-edges':
    'relative isolate flex min-w-0 shrink-0 flex-col ' +
    'before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:border-b-2 before:border-rop-border-subtle forced-colors:before:border-[CanvasText]!',
  'rop-scroll-edge':
    'absolute top-0 bottom-0.5 z-rop-sticky flex w-[48px] cursor-pointer select-none items-center text-rop-text-muted ' +
    'from-rop-surface from-50% to-transparent ' +
    'forced-colors:bg-none forced-colors:bg-[Canvas] forced-colors:text-[CanvasText] print:hidden',
};

describe('the component classes of Button and Checkbox (styles/controls.css)', () => {
  it.each(Object.entries(expected))('%s applies the utilities the component listed', (name, utilities) => {
    expect(classes.get(name)).toEqual(utilities.split(' '));
  });

  it('every class of the stylesheet is pinned above, each one a single @apply', () => {
    expect([...classes.keys()].sort()).toEqual(Object.keys(expected).sort());
    expect([...css.matchAll(/@utility /g)]).toHaveLength(classes.size);
  });

  it('the components name every class, and only classes the stylesheet defines', () => {
    const used = new Set([
      ...[...buttonSource.matchAll(/(?<![\w-])(rop-btn[\w-]*)/g)].map((m) => m[1]!),
      ...[...checkboxSource.matchAll(/(?<![\w-])(rop-checkbox[\w-]*)/g)].map((m) => m[1]!),
      // Its code only: a comment that names a class is not a use of it.
      ...[...listStylesSource.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').matchAll(/(?<![\w-])(rop-list-(?!report)[\w-]*)/g)].map((m) => m[1]!),
      ...[...objectPageStylesSource.replace(/\/\/.*$/gm, '').matchAll(/(?<![\w-])(rop-op-[\w-]*)/g)].map((m) => m[1]!),
      ...[...scrollEdgesSource.replace(/\/\/.*$/gm, '').matchAll(/(?<![\w-])(rop-scroll-edge[\w-]*)/g)].map((m) => m[1]!),
    ]);
    expect([...used].sort()).toEqual(Object.keys(expected).sort());
  });
});
