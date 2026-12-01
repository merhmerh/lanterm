// Tooltips: `{@attach tip('Split right')}` on any element. One ui-sdk Tooltip (components/Tooltips.svelte,
// mounted once in App) follows the pointer from element to element, like a toolbar's.
import type { Attachment } from 'svelte/attachments';
import { createTooltipController } from '@ui-sdk/svelte/tooltip';

export const tooltip = createTooltipController<string>();

const DELAY = 500;
/** Moving to the next element within this time shows its tip at once. */
const GRACE = 300;

let owner: Element | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let closedAt = 0;

function show(el: Element, text: string) {
  owner = el;
  void tooltip.open({ payload: text, anchor: el });
}

function hide(el: Element) {
  clearTimeout(timer);
  if (owner !== el) return;
  owner = null;
  closedAt = Date.now();
  tooltip.close();
}

/** True when an element's text is cut off (ellipsis): the tip then shows the whole text. */
export const clipped = (el: HTMLElement): boolean => el.scrollWidth > el.clientWidth;

/**
 * Shows `text` beside the element on hover and keyboard focus. Names an element that has no name of its own.
 * `when` limits it to moments it adds something, e.g. `clipped` for text that may be cut off.
 */
export function tip(text: string, when?: (el: HTMLElement) => boolean): Attachment<HTMLElement> {
  return (el) => {
    if (!text) return;
    // data-tip-label: the name came from the tip, so it follows the text.
    if ('tipLabel' in el.dataset || (!el.hasAttribute('aria-label') && !el.textContent?.trim())) {
      el.dataset.tipLabel = '';
      el.setAttribute('aria-label', text);
    } else if (el.getAttribute('aria-label') !== text) el.setAttribute('aria-description', text);

    const enter = () => {
      clearTimeout(timer);
      if (when && !when(el)) return;
      const instant = owner !== null || Date.now() - closedAt < GRACE;
      timer = setTimeout(() => show(el, text), instant ? 0 : DELAY);
    };
    const leave = () => hide(el);
    const focus = () => el.matches(':focus-visible') && (!when || when(el)) && show(el, text);

    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', leave);
    el.addEventListener('focus', focus);
    el.addEventListener('blur', leave);
    // The text changed while shown: show the new one.
    if (owner === el) show(el, text);
    return () => {
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', leave);
      el.removeEventListener('focus', focus);
      el.removeEventListener('blur', leave);
      el.removeAttribute('aria-description');
      if (owner === el) {
        clearTimeout(timer);
        // Re-attaching with new text keeps the tip open (handled above); a removed element closes it.
        queueMicrotask(() => {
          if (owner === el && !el.isConnected) hide(el);
        });
      }
    };
  };
}
