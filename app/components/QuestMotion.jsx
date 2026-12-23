"use client";
import { useEffect } from "react";
import { mountQuestMotion } from "@/lib/quest-motion.mjs";

// Signature motion (see app/quest-motion.css). The opening is plain markup shown only while
// <html data-opening> is set by the inline boot script, so it needs no JavaScript to finish.
export default function QuestMotion() {
  useEffect(() => mountQuestMotion(), []);
  return (
    <div className="qm-opening" aria-hidden="true">
      <i className="qm-cut qm-cut-a" />
      <i className="qm-cut qm-cut-b" />
      <svg className="qm-trail" viewBox="0 0 100 100" preserveAspectRatio="none">
        <line x1="0" y1="100" x2="100" y2="0" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="qm-mark">
        Q<b>↗</b>
      </span>
    </div>
  );
}
