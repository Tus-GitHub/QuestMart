"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { inWindow, plainClick, tellWorld, whereTo } from "@/lib/hall/stay.mjs";

/** Inside the window of the walk-in world: says which page it is on and hands over what does not belong in a window. */
export default function HallWindow() {
  const pathname = usePathname();
  useEffect(() => {
    if (inWindow()) tellWorld({ at: window.location.pathname + window.location.search + window.location.hash });
  }, [pathname]);
  useEffect(() => {
    if (!inWindow()) return;
    function click(e) {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link || (link.target && link.target !== "_self")) return;
      const { kind, at } = whereTo(link.href, window.location.origin);
      if (kind === "away") {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      } else if ((kind === "world" || kind === "games" || kind === "staff") && plainClick(e)) {
        e.preventDefault();
        e.stopPropagation();
        tellWorld({ at });
      }
    }
    // On the way down, so a dialog or list that Esc is about to close is still there to be seen.
    function key(e) {
      if (e.key !== "Escape" || document.querySelector('dialog[open], [aria-expanded="true"]')) return;
      if (e.target instanceof Element && e.target.matches("input, textarea, select")) return;
      tellWorld({ close: true });
    }
    document.addEventListener("click", click, true);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("click", click, true);
      window.removeEventListener("keydown", key, true);
    };
  }, []);
  return null;
}
