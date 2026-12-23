import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  OPENING_KEY,
  openingBootScript,
  planDeal,
  sparkOffsets,
} from "../lib/quest-motion.mjs";

function boot({ pathname = "/", hash = "", paused = null, reduced = false, session = {} } = {}) {
  const dataset = {};
  vm.runInNewContext(openingBootScript, {
    location: { pathname, hash },
    sessionStorage: {
      getItem: (key) => session[key] ?? null,
      setItem: (key, value) => (session[key] = value),
    },
    localStorage: { getItem: () => paused },
    matchMedia: () => ({ matches: reduced }),
    document: { documentElement: { dataset } },
  });
  return { opening: dataset.opening, session };
}

test("the opening plays once per session on the home page", () => {
  const first = boot();
  assert.equal(first.opening, "play");
  assert.equal(first.session[OPENING_KEY], "1");
  assert.equal(boot({ session: first.session }).opening, undefined);
});

test("the opening respects motion settings, other pages and deep links", () => {
  assert.equal(boot({ paused: "true" }).opening, undefined);
  assert.equal(boot({ reduced: true }).opening, undefined);
  assert.equal(boot({ pathname: "/marketplace" }).opening, undefined);
  assert.equal(boot({ hash: "#discover" }).opening, undefined);
});

test("the opening is skipped, not broken, when storage is blocked", () => {
  const dataset = {};
  assert.doesNotThrow(() =>
    vm.runInNewContext(openingBootScript, {
      location: { pathname: "/", hash: "" },
      sessionStorage: { getItem: () => { throw new Error("blocked"); } },
      document: { documentElement: { dataset } },
    }),
  );
  assert.equal(dataset.opening, undefined);
});

test("only visible cards are dealt; kept cards slide from where they were", () => {
  const kept = { name: "kept" }, added = { name: "added" }, below = { name: "below" }, above = { name: "above" };
  const rect = (top) => ({ top, bottom: top + 100 });
  const plan = planDeal(
    [
      { element: above, rect: rect(-300) },
      { element: kept, rect: rect(100) },
      { element: added, rect: rect(100) },
      { element: below, rect: rect(900) },
    ],
    new Map([[kept, { x: 40, y: 0 }]]),
    800,
  );
  assert.deepEqual(plan.map(({ element, order }) => [element.name, order]), [["kept", 0], ["added", 1]]);
  assert.deepEqual(plan[0].from, { x: 40, y: 0 });
  assert.equal(plan[1].from, null);
});

test("sparks spread evenly around the saved button", () => {
  const spots = sparkOffsets(8, 46);
  assert.equal(spots.length, 8);
  assert.equal(new Set(spots.map(({ x, y }) => `${x},${y}`)).size, 8);
  for (const { x, y } of spots) assert.ok(Math.abs(Math.hypot(x, y) - 46) < 1);
});
