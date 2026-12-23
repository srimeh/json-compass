import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const DELAY = 400;
/** Going from one button to the next shows its hint at once. */
const GRACE = 400;

/**
 * Shows the `title` of whatever is under the pointer or has the keyboard focus. The browser's own
 * hints are slow and don't always appear inside VS Code. One of these serves the whole page.
 */
export function Hints() {
  const [hint, setHint] = useState<{ text: string; around: DOMRect } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current: HTMLElement | null = null;
    let text = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;
    let hiddenAt = 0;
    // Without its title the element doesn't get the browser's hint as well.
    const take = () => {
      const title = current?.getAttribute('title');
      if (!title) return;
      text = title;
      current!.removeAttribute('title');
      if (shown) show();
    };
    const observer = new MutationObserver(take);
    const show = () => {
      if (!current?.isConnected) return;
      shown = true;
      setHint({ text, around: current.getBoundingClientRect() });
    };
    const hide = () => {
      clearTimeout(timer);
      if (shown) hiddenAt = Date.now();
      shown = false;
      setHint(null);
    };
    const leave = () => {
      hide();
      observer.disconnect();
      if (current && !current.hasAttribute('title')) current.setAttribute('title', text);
      current = null;
    };
    const enter = (el: HTMLElement | null) => {
      if (el && el === current) return;
      leave();
      if (!el) return;
      current = el;
      take();
      observer.observe(el, { attributes: true, attributeFilter: ['title'] });
      timer = setTimeout(show, Date.now() - hiddenAt < GRACE ? 0 : DELAY);
    };
    const find = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>('[title]') : null;
      // The current one has lost its title.
      return current && target instanceof Node && current.contains(target) && !(el && el !== current && current.contains(el)) ? current : el;
    };
    const onOver = (e: PointerEvent) => enter(find(e.target));
    const onFocus = (e: FocusEvent) => (e.target as Element).matches('button:focus-visible') && enter(find(e.target));

    document.addEventListener('pointerover', onOver);
    document.documentElement.addEventListener('pointerleave', leave);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', leave);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('blur', leave);
    return () => {
      leave();
      document.removeEventListener('pointerover', onOver);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', leave);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', leave);
    };
  }, []);

  // Below the element, or above it if there is no room; never outside the page.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !hint) return;
    const { around } = hint;
    const { width, height } = el.getBoundingClientRect();
    const below = around.bottom + 6;
    el.style.left = `${Math.max(6, Math.min(innerWidth - width - 6, around.left + around.width / 2 - width / 2))}px`;
    el.style.top = `${below + height + 6 > innerHeight ? Math.max(6, around.top - height - 6) : below}px`;
  }, [hint]);

  return (
    hint && (
      <div
        ref={box}
        role="tooltip"
        className="pointer-events-none fixed top-0 left-0 z-50 max-h-60 w-max max-w-[min(22rem,calc(100vw-12px))] overflow-hidden rounded border border-[var(--vscode-editorHoverWidget-border)] bg-[var(--vscode-editorHoverWidget-background)] px-2 py-1 text-[12px] leading-4 break-words whitespace-pre-line text-[var(--vscode-editorHoverWidget-foreground)] shadow-md"
      >
        {hint.text}
      </div>
    )
  );
}
