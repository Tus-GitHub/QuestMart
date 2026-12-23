"use client";
import { useEffect, useRef, useState } from "react";
import Ola from "ola";

const TIME = 450;
// The page swaps the count for a "finding" message while it loads, so the
// number to start from is kept here, outside the component.
let last = 0;

// A count that glides to its new value when filters change. Screen readers
// get the final number only, once; reduced motion shows it straight away.
export default function RollingCount({ value }) {
  const label = useRef(null);
  const [first] = useState(() => last);
  useEffect(() => {
    const show = (number) => {
      last = number;
      if (label.current) label.current.textContent = Math.round(number);
    };
    if (
      last === value ||
      document.documentElement.dataset.motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      show(value);
      return;
    }
    const gliding = Ola(last, TIME);
    gliding.set(value);
    // Ola refuses to answer if the device's clock is set back mid-count.
    const between = () => {
      try {
        return gliding.value;
      } catch {
        return value;
      }
    };
    const end = performance.now() + TIME;
    let frame = requestAnimationFrame(function step(now) {
      show(now < end ? between() : value);
      if (now < end) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <>
      <span aria-hidden="true" ref={label}>
        {first}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}
