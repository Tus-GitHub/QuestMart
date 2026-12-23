import test from "node:test";
import assert from "node:assert/strict";
import { along, damp, nextQuality, settle, storyRanges, vaultPose } from "../lib/quest-path.mjs";
import { questAllowed } from "../lib/quest-stage.mjs";

const page = { heroBottom: 720, stageTop: 1140, pinTop: 140, pinLength: 1800, bannerTop: 5160, stepsTop: 5700 };

test("scenes follow each other and finish by the end of the page on any screen", () => {
  // `below` is everything from the top of the step cards to the end of the page: cards plus footer.
  for (const view of [560, 720, 1080, 1440, 2160])
    for (const below of [450, 700, 1200]) {
      const max = page.stepsTop + below - view;
      const r = storyRanges({ ...page, view, max });
      const order = [r.fly[0], r.pin[0], r.pin[1], r.climb[1], r.dive[0], r.roll[0], r.roll[1], r.dock[1]];
      for (let i = 1; i < order.length; i++)
        assert.ok(order[i] >= order[i - 1], `step ${i} runs backwards at ${view}px / ${max}px: ${order}`);
      for (const [name, [from, to]] of Object.entries(r))
        assert.ok(to > from, `${name} is empty at ${view}px / ${max}px`);
      assert.ok(r.dock[1] <= max, `the disc is not home by the end at ${view}px / ${max}px`);
    }
});

test("the vault starts and ends closed, and only the lead disc stays out", () => {
  for (const narrow of [false, true])
    for (const index of [0, 1, 2]) {
      const start = vaultPose(0, index, 1, narrow),
        end = vaultPose(1, index, 1, narrow);
      assert.equal(start.open, 0);
      assert.equal(start.rise, 0);
      assert.ok(end.open < 1e-9, `case ${index} is still open`);
      assert.ok(end.spot < 1e-9, `case ${index} is still in the spotlight`);
      assert.equal(Math.round(end.rise), index === 1 ? 1 : 0);
    }
});

test("on phones only one case is ever open", () => {
  for (let step = 0; step <= 200; step++) {
    const open = [0, 1, 2].filter((index) => vaultPose(step / 200, index, 1, true).open > 0.02);
    assert.ok(open.length <= 1, `cases ${open} are open together at ${step / 200}`);
  }
  for (const index of [0, 1, 2]) {
    const widest = Math.max(...Array.from({ length: 201 }, (_, i) => vaultPose(i / 200, index, 1, true).open));
    assert.ok(widest > 0.99, `case ${index} never opens fully`);
  }
});

test("curves pass through their points and smoothing ignores the frame rate", () => {
  const points = [[0, 0], [10, 5], [30, -5], [40, 0]];
  const near = (actual, expected) =>
    actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${actual} is not ${expected}`));
  near(along(points, 0), points[0]);
  near(along(points, 1 / 3), points[1]);
  near(along(points, 1), points[3]);
  let slow = 0,
    fast = 0;
  for (let i = 0; i < 30; i++) slow = damp(slow, 100, 8, 1 / 30);
  for (let i = 0; i < 120; i++) fast = damp(fast, 100, 8, 1 / 120);
  assert.ok(Math.abs(slow - fast) < 1e-6);
  near([settle(0), settle(1)], [0, 1]);
});

test("quality drops only while it helps, then falls back to CSS when hopeless", () => {
  assert.equal(nextQuality({ level: 0 }, 17, 4).level, 0);
  const lower = nextQuality({ level: 0 }, 45, 4);
  assert.equal(lower.level, 1);
  const back = nextQuality(lower, 44, 4);
  assert.equal(back.level, 0, "no gain: sharpness comes back");
  assert.equal(back.settled, true);
  assert.equal(nextQuality(lower, 34, 4).level, 2, "real gain: keep going");
  const once = nextQuality({ level: 0, settled: true }, 90, 4);
  assert.equal(once.level, 0, "one slow spell is forgiven");
  assert.equal(nextQuality(once, 90, 4).level, -1);
  assert.equal(nextQuality(nextQuality(once, 40, 4), 90, 4).level, 0, "a normal spell resets it");
});

test("the 3D journey respects motion, data saving, memory and small screens", () => {
  const fine = { motion: "on", reduced: false, saveData: false, memory: 8, height: 800, needed: 600 };
  assert.equal(questAllowed(fine), true);
  assert.equal(questAllowed({ ...fine, memory: undefined }), true);
  for (const change of [{ motion: "off" }, { reduced: true }, { saveData: true }, { memory: 2 }, { height: 599 }])
    assert.equal(questAllowed({ ...fine, ...change }), false, JSON.stringify(change));
});
