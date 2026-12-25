"use client";
import { usePathname } from "next/navigation";
import { HALL_PATH } from "@/lib/hall/plan.mjs";

// The walk-in hall fills the screen and has controls of its own, so the page frame steps aside there.
export default function OutsideHall({ children }) {
  return usePathname() === HALL_PATH ? null : children;
}
