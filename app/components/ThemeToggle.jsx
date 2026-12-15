"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { m } from "motion/react";
import { useUI } from "./UIProvider";
import { applyScheme, readScheme } from "@/lib/theme.mjs";

const spring = { type: "spring", stiffness: 260, damping: 18 };
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * Dark/light switch.
 * - The icon morphs between a moon and a sun (Motion springs).
 * - The new theme spreads out from the button as a circle (View Transitions API), the old one
 *   sinks back slightly. Browsers without View Transitions, the site's motion toggle and system
 *   reduced-motion all get an instant, animation-free switch.
 */
export default function ThemeToggle() {
  const { motionDisabled } = useUI();
  const [scheme, setScheme] = useState("dark");
  const busy = useRef(false);
  useEffect(() => {
    const current = readScheme();
    setScheme(current);
    // The boot script runs before the theme-color <meta> exists; bring it in line now.
    if (current === "light") applyScheme(current);
    // Keep every open tab in step.
    function sync(event) {
      if (event.key !== "questmart:theme:v1") return;
      const next = event.newValue === "light" ? "light" : "dark";
      applyScheme(next);
      setScheme(next);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  async function toggle(event) {
    if (busy.current) return;
    const next = readScheme() === "dark" ? "light" : "dark";
    const commit = () => {
      applyScheme(next);
      flushSync(() => setScheme(next));
    };
    if (motionDisabled || !document.startViewTransition) {
      commit();
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const x = box.left + box.width / 2,
      y = box.top + box.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    busy.current = true;
    const root = document.documentElement;
    root.dataset.themeSwitch = next;
    try {
      const transition = document.startViewTransition(commit);
      await transition.ready;
      const timing = { duration: 760, easing: "cubic-bezier(.7,0,.25,1)" };
      root.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${radius}px at ${x}px ${y}px)`,
          ],
        },
        { ...timing, pseudoElement: "::view-transition-new(root)" },
      );
      root.animate(
        { transform: ["scale(1)", "scale(.965)"], filter: ["brightness(1)", "brightness(.7)"] },
        { ...timing, pseudoElement: "::view-transition-old(root)" },
      );
      await transition.finished;
    } catch {
      // The switch itself already happened (or happens now); only the animation was skipped.
      if (readScheme() !== next) commit();
    } finally {
      delete root.dataset.themeSwitch;
      busy.current = false;
    }
  }

  const dark = scheme === "dark";
  return (
    <button
      type="button"
      className="icon-button theme-toggle"
      onClick={toggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      aria-pressed={!dark}
      title={dark ? "Light theme" : "Dark theme"}
    >
      <m.svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        initial={false}
        animate={{ rotate: dark ? -40 : 90 }}
        transition={spring}
      >
        <mask id="theme-toggle-moon">
          <rect width="24" height="24" fill="white" />
          <m.circle
            fill="black"
            r="7"
            initial={false}
            animate={dark ? { cx: 17, cy: 7 } : { cx: 30, cy: -6 }}
            transition={spring}
          />
        </mask>
        <m.circle
          cx="12"
          cy="12"
          fill="currentColor"
          mask="url(#theme-toggle-moon)"
          initial={false}
          animate={{ r: dark ? 8.5 : 4.6 }}
          transition={spring}
        />
        <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          {RAYS.map((angle, index) => (
            <g key={angle} transform={`rotate(${angle} 12 12)`}>
              <m.line
                x1="12"
                y1="2.6"
                x2="12"
                y2="4.8"
                initial={false}
                animate={dark ? { opacity: 0, scale: 0.3 } : { opacity: 1, scale: 1 }}
                transition={{ ...spring, delay: dark ? 0 : 0.04 * index }}
              />
            </g>
          ))}
        </g>
      </m.svg>
      <span className="theme-toggle-glow" aria-hidden="true" />
    </button>
  );
}
