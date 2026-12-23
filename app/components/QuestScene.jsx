"use client";
import { useEffect } from "react";
import { mountQuestStage } from "@/lib/quest-stage.mjs";

// The home page's 3D journey. Draws nothing itself: the scene adds one canvas over the page when the
// device and the player's motion settings allow it (see lib/quest-stage.mjs).
export default function QuestScene() {
  useEffect(() => mountQuestStage({ load: () => import("@/lib/quest-scene.mjs") }), []);
  return null;
}
