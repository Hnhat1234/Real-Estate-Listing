"use client";

import { useEffect, useRef } from "react";

// A single highlight follows pointer and keyboard navigation. The leading
// edge moves faster so that the pill stretches while changing targets.
export function GlidePane() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const pane = ref.current;
    const track = pane?.parentElement;
    if (!pane || !track) return;

    let last: HTMLElement | null = null;
    const place = (target: HTMLElement | null) => {
      if (!target || !target.offsetHeight) {
        pane.style.opacity = "0";
        last = null;
        return;
      }
      const x = target.offsetLeft;
      const y = target.offsetTop;
      pane.style.transitionDuration = last && last !== target
        ? [
            y < last.offsetTop ? "340ms" : "510ms",
            x > last.offsetLeft ? "340ms" : "510ms",
            y > last.offsetTop ? "340ms" : "510ms",
            x < last.offsetLeft ? "340ms" : "510ms",
            "170ms",
          ].join(", ")
        : "0s, 0s, 0s, 0s, 170ms";
      pane.style.inset = `${y}px ${track.clientWidth - x - target.offsetWidth}px ${track.clientHeight - y - target.offsetHeight}px ${x}px`;
      pane.style.opacity = "1";
      last = target;
    };
    const selected = () => track.querySelector<HTMLElement>("[aria-current]");
    const restore = () => place(track.querySelector<HTMLElement>(":focus-visible") ?? selected());
    const highlight = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const item = event.target.closest<HTMLElement>("a, button");
      if (item?.parentElement === track) place(item);
    };
    const onBlur = (event: FocusEvent) => {
      if (!track.contains(event.relatedTarget as Node | null)) place(selected());
    };
    const sizes = new ResizeObserver(() => place(last ?? selected()));
    sizes.observe(track);
    const current = new MutationObserver(restore);
    current.observe(track, { subtree: true, attributeFilter: ["aria-current"] });
    track.addEventListener("pointerover", highlight);
    track.addEventListener("pointerleave", restore);
    track.addEventListener("focusin", highlight);
    track.addEventListener("focusout", onBlur);
    return () => {
      sizes.disconnect();
      current.disconnect();
      track.removeEventListener("pointerover", highlight);
      track.removeEventListener("pointerleave", restore);
      track.removeEventListener("focusin", highlight);
      track.removeEventListener("focusout", onBlur);
    };
  }, []);

  return <span ref={ref} aria-hidden="true" className="glide-pane" />;
}
