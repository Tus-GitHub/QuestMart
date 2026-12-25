"use client";
import Link from "next/link";
import { HALL_PATH } from "@/lib/hall/plan.mjs";

/** The two ways to see the shop: the normal pages, or the hall you can walk around in. */
export default function ViewSwitch({ hifi = false, onNormal }) {
  return (
    <div className="view-switch" role="group" aria-label="View">
      <Link href="/" aria-current={hifi ? undefined : "true"} onClick={onNormal}>
        Browse
      </Link>
      <Link href={HALL_PATH} aria-current={hifi ? "true" : undefined} prefetch={false}>
        Walk in
      </Link>
    </div>
  );
}
