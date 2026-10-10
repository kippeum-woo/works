import assert from "node:assert/strict";
import test from "node:test";
import Matter from "matter-js";
import decomp from "poly-decomp";
import { createWorld } from "../src/world.js";

const lShape = [
  { x: -20, y: -30 },
  { x: 20, y: -30 },
  { x: 20, y: -10 },
  { x: 0, y: -10 },
  { x: 0, y: 30 },
  { x: -20, y: 30 },
];

function tiers() {
  return [0, 1, 2].map((tier) => ({
    vertices: lShape.map((vertex) => ({
      x: vertex.x * (1 + tier * 0.2),
      y: vertex.y * (1 + tier * 0.2),
    })),
    displayWidth: 40 * (1 + tier * 0.2),
    displayHeight: 60 * (1 + tier * 0.2),
    imageOffset: { x: 0, y: 0 },
  }));
}

test("touching same-tier pieces merge once and a final pair does not", () => {
  const world = createWorld(Matter, {
    decomp,
    width: 380,
    height: 560,
    lineY: 80,
    tiers: tiers(),
  });
  world.drop(0, 160, 0);
  world.drop(0, 190, 400);
  for (let i = 0; i < 180; i += 1) world.step(16);
  const pieces = world.pieces();
  assert.equal(world.score, 20);
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].plugin.tier, 1);

  const finals = createWorld(Matter, {
    decomp,
    width: 380,
    height: 560,
    lineY: 80,
    tiers: tiers(),
  });
  finals.drop(2, 150, 0);
  finals.drop(2, 190, 400);
  for (let i = 0; i < 180; i += 1) finals.step(16);
  assert.equal(finals.score, 0);
  assert.equal(finals.pieces().length, 2);
  assert.ok(finals.pieces().every((piece) => piece.plugin.tier === 2));
});

test("a sustained overflow ends the round and restart clears score but not the caller sequence", () => {
  const sequence = ["cup", "book"];
  const world = createWorld(Matter, {
    decomp,
    width: 380,
    height: 560,
    lineY: 80,
    tiers: tiers(),
  });
  const body = world.drop(0, 180, 0);
  Matter.Body.setStatic(body, true);
  Matter.Body.setPosition(body, { x: 180, y: 40 });
  world.step(16);
  assert.equal(world.over, false);
  for (let i = 0; i < 100; i += 1) world.step(16);
  assert.equal(world.over, true);
  assert.equal(world.canDrop(), false);
  const scoreBefore = world.score;
  world.clearPieces();
  assert.equal(world.score, 0);
  assert.equal(world.over, false);
  assert.equal(world.pieces().length, 0);
  assert.deepEqual(sequence, ["cup", "book"]);
  assert.equal(scoreBefore, 0);
});
