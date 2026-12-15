"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// Site-wide, dependency-free page motion:
//  * Anything marked data-appear fades up as it scrolls into view. Elements
//    that start in view play their entrance immediately from CSS alone; only
//    elements below the fold are held back (class await-appear) and released
//    by one shared IntersectionObserver, staggered per batch.
//  * Route changes give <main> a short fade (class route-enter).
// Both respect the site motion toggle and prefers-reduced-motion.
export default function PageMotion() {
  const pathname = usePathname();
  const firstRoute = useRef(true);

  useEffect(() => {
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    const main = document.getElementById("main-content");
    if (!main || document.documentElement.dataset.motion === "off") return;
    main.classList.remove("route-enter");
    // Force a style flush so the animation restarts on quick consecutive routes.
    void main.offsetWidth;
    main.classList.add("route-enter");
    const done = () => main.classList.remove("route-enter");
    main.addEventListener("animationend", done, { once: true });
    return () => main.removeEventListener("animationend", done);
  }, [pathname]);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const root = document.documentElement;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const seen = new WeakSet();
    const observer = new IntersectionObserver(
      (entries) => {
        entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) =>
              a.boundingClientRect.top - b.boundingClientRect.top ||
              a.boundingClientRect.left - b.boundingClientRect.left,
          )
          .forEach((entry, index) => {
            entry.target.style.setProperty("--appear-i", Math.min(index, 5));
            entry.target.classList.remove("await-appear");
            observer.unobserve(entry.target);
          });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.04 },
    );
    function consider(element) {
      if (seen.has(element)) return;
      seen.add(element);
      if (root.dataset.motion === "off" || reduced.matches) return;
      if (element.getBoundingClientRect().top > window.innerHeight * 0.94) {
        element.classList.add("await-appear");
        observer.observe(element);
      }
    }
    function scan(scope) {
      if (scope.matches?.("[data-appear]")) consider(scope);
      scope.querySelectorAll?.("[data-appear]").forEach(consider);
    }
    scan(document);
    const mutations = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node.nodeType === 1) scan(node);
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);

  // Pointer spotlight: cards expose the pointer position as --mx/--my (used by the light theme).
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    function move(event) {
      const card = event.target.closest?.(".game-card, .market-card, .step-card, .history-card");
      if (!card) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${event.clientX - box.left}px`);
        card.style.setProperty("--my", `${event.clientY - box.top}px`);
      });
    }
    document.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", move);
    };
  }, []);

  return null;
}
