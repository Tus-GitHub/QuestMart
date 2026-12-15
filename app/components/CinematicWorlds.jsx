"use client";

import { useEffect, useRef, useState } from "react";

export default function CinematicWorlds({
  games,
  paused,
  controller,
  progress,
}) {
  const host = useRef(null),
    pausedRef = useRef(paused),
    requestLoad = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    pausedRef.current = paused;
    controller.current?.setPaused(paused);
    if (!paused) requestLoad.current?.();
  }, [paused, controller]);
  useEffect(() => {
    const element = host.current;
    let disposed = false,
      loading = false,
      visible = false;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReady(false);
    async function load() {
      if (
        disposed ||
        loading ||
        controller.current ||
        !visible ||
        pausedRef.current ||
        preference.matches ||
        navigator.connection?.saveData
      )
        return;
      loading = true;
      try {
        const { createWorldScene } = await import("@/lib/journey-scene.mjs");
        if (
          disposed || !visible || pausedRef.current || preference.matches ||
          navigator.connection?.saveData
        ) return;
        controller.current = createWorldScene(element, games, {
          paused: pausedRef.current,
          onReady: () => {
            if (!disposed) setReady(true);
          },
          onUnavailable: () => {
            if (!disposed) setReady(false);
          },
        });
        controller.current.setProgress(progress.current);
      } catch {
        if (!disposed) setReady(false);
      } finally {
        loading = false;
      }
    }
    requestLoad.current = () => load();
    // The backdrop photo is already on screen, so the 3D module can wait until the page has
    // finished loading and the main thread is idle. This keeps it off the critical path.
    let idle = 0,
      started = document.readyState === "complete";
    function schedule() {
      if (!started || idle || disposed) return;
      idle = -1; // pending; the callback may run synchronously
      const run = () => {
        idle = 0;
        load();
      };
      const handle = window.requestIdleCallback
        ? window.requestIdleCallback(run, { timeout: 1200 })
        : window.setTimeout(run, 200);
      if (idle === -1) idle = handle;
    }
    function pageLoaded() {
      started = true;
      if (visible) schedule();
    }
    if (!started) window.addEventListener("load", pageLoaded, { once: true });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
    });
    observer.observe(element);
    return () => {
      disposed = true;
      window.removeEventListener("load", pageLoaded);
      if (idle > 0)
        (window.requestIdleCallback ? window.cancelIdleCallback : window.clearTimeout)(idle);
      requestLoad.current = null;
      observer.disconnect();
      controller.current?.dispose();
      controller.current = null;
    };
  }, [games, controller, progress]);
  return (
    <div
      className="cinematic-world-scene"
      data-ready={ready}
      ref={host}
      aria-hidden="true"
    />
  );
}
