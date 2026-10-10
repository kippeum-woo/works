import assert from "node:assert/strict";
import test from "node:test";
import {
  addDistinct,
  fitAspect,
  markOverflow,
  moveItem,
  OVERFLOW_GRACE_MS,
  removeAt,
  resolveMerges,
  takeDrop,
  tierSize,
} from "../src/rules.js";

test("tier sizes increase and keep aspect ratio", () => {
  assert.ok(tierSize(0, 3) < tierSize(1, 3));
  assert.ok(tierSize(1, 3) < tierSize(2, 3));
  const wide = fitAspect(2, tierSize(1, 3));
  assert.equal(wide.width, tierSize(1, 3));
  assert.equal(wide.height, tierSize(1, 3) / 2);
  const tall = fitAspect(0.5, 80);
  assert.equal(tall.height, 80);
  assert.equal(tall.width, 40);
});

test("sequence edits are distinct and freeze during a round", () => {
  assert.deepEqual(addDistinct(["a"], "a", false), ["a"]);
  assert.deepEqual(addDistinct(["a"], "b", false), ["a", "b"]);
  assert.deepEqual(addDistinct(["a"], "b", true), ["a"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 1, false), ["b", "a", "c"]);
  assert.deepEqual(moveItem(["a", "b"], 0, 1, true), ["a", "b"]);
  assert.deepEqual(removeAt(["a", "b"], 0, true), ["a", "b"]);
});

test("next preview is the upcoming drop", () => {
  const first = takeDrop(["mug", "lamp"]);
  assert.equal(first.tier, "mug");
  assert.deepEqual(first.queue, ["lamp"]);
});

test("same-tier contact merges once and chains do not double-score", () => {
  const first = resolveMerges(
    [
      { id: "a", tier: 0, x: 0, y: 10 },
      { id: "b", tier: 0, x: 4, y: 14 },
      { id: "c", tier: 0, x: 9, y: 10 },
    ],
    [
      ["a", "b"],
      ["b", "c"],
      ["a", "c"],
    ],
    4,
  );
  assert.equal(first.awards.length, 1);
  assert.equal(first.score, 20);
  assert.equal(first.spawned.length, 1);
  assert.equal(first.spawned[0].tier, 1);
  assert.equal(first.spawned[0].x, 2);
  assert.equal(first.spawned[0].y, 12);
  assert.equal(new Set(first.removed).size, 2);

  const second = resolveMerges(
    [
      { id: "c", tier: 1, x: 8, y: 8 },
      first.spawned[0],
    ],
    [["c", first.spawned[0].id, "chain", 6, 7]],
    4,
  );
  assert.equal(second.awards.length, 1);
  assert.equal(second.spawned[0].tier, 2);
  assert.equal(second.spawned[0].x, 6);
  assert.equal(second.spawned[0].y, 7);
});

test("different tiers and the final tier do not merge", () => {
  const different = resolveMerges(
    [
      { id: "a", tier: 0, x: 0, y: 0 },
      { id: "b", tier: 1, x: 1, y: 1 },
    ],
    [["a", "b"]],
    3,
  );
  assert.equal(different.awards.length, 0);
  const finalTier = resolveMerges(
    [
      { id: "a", tier: 2, x: 0, y: 0 },
      { id: "b", tier: 2, x: 1, y: 1 },
    ],
    [["a", "b"]],
    3,
  );
  assert.equal(finalTier.spawned.length, 0);
});

test("overflow waits out the grace period and ignores a brief entry", () => {
  const entering = markOverflow([{ id: "a", top: 10, aboveSince: null }], 40, 0);
  assert.equal(entering.ended, false);
  const still = markOverflow(entering.pieces, 40, OVERFLOW_GRACE_MS - 1);
  assert.equal(still.ended, false);
  const held = markOverflow(still.pieces, 40, OVERFLOW_GRACE_MS);
  assert.equal(held.ended, true);
  const passed = markOverflow([{ id: "a", top: 80, aboveSince: 0 }], 40, 5000);
  assert.equal(passed.ended, false);
  assert.equal(passed.pieces[0].aboveSince, null);
});
