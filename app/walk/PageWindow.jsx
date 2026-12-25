"use client";
import { useEffect, useRef, useState } from "react";
import { pageName, WINDOW } from "@/lib/hall/stay.mjs";

/**
 * A page of the shop in a window over the world, so everything on it, and wherever it leads, stays in
 * walk-in. `src` is where it opens; after that the page moves on by itself and `at` follows it.
 */
export default function PageWindow({ src, at, onClose, onMove }) {
  const frame = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const name = pageName(at);
  useEffect(() => {
    function hear(e) {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const news = e.data?.hall;
      if (news?.close) onClose();
      else if (typeof news?.at === "string") onMove(news.at);
    }
    function key(e) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    }
    window.addEventListener("message", hear);
    document.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("message", hear);
      document.removeEventListener("keydown", key);
    };
  }, [onClose, onMove]);
  useEffect(() => {
    const before = document.activeElement;
    frame.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <section className="hall-window" role="dialog" aria-label={name}>
      <header>
        <button type="button" aria-label="Back to the world" onClick={onClose}>
          ‹ Back<span> to the world</span>
        </button>
        <h2>{name}</h2>
      </header>
      {loaded ? null : <p role="status">Opening</p>}
      <iframe ref={frame} name={WINDOW} src={src} title={name} data-loaded={loaded || undefined} onLoad={() => setLoaded(true)} />
    </section>
  );
}
