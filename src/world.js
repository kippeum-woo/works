import { markOverflow, OVERFLOW_GRACE_MS, resolveMerges } from "./rules.js";
import { centroid } from "./contour.js";

export function createWorld(Matter, options) {
  if (options.decomp) Matter.Common.setDecomp(options.decomp);
  const width = options.width;
  const height = options.height;
  const lineY = options.lineY;
  const engine = Matter.Engine.create({ enableSleeping: false });
  engine.gravity.y = 1.15;
  const pieces = new Map();
  const pending = [];
  let score = 0;
  let over = false;
  let simTime = 0;
  let dropLockedUntil = 0;

  const wall = 28;
  const walls = [
    Matter.Bodies.rectangle(width / 2, height + 16, width, 40, { isStatic: true, label: "wall" }),
    Matter.Bodies.rectangle(-16, height / 2, 40, height, { isStatic: true, label: "wall" }),
    Matter.Bodies.rectangle(width + 16, height / 2, 40, height, { isStatic: true, label: "wall" }),
  ];
  Matter.World.add(engine.world, walls);

  Matter.Events.on(engine, "collisionStart", (event) => {
    if (over) return;
    for (const pair of event.pairs) pending.push(pair);
  });

  function pieceRoot(body) {
    let current = body;
    while (current.parent && current.parent !== current) current = current.parent;
    if (current.plugin && current.plugin.tier != null) return current;
    return null;
  }

  function addPiece(tier, x, y, extra = {}) {
    const spec = options.tiers[tier];
    if (!spec) return null;
    const bodyOptions = {
      friction: 0.42,
      frictionStatic: 0.7,
      restitution: 0.05,
      density: 0.0014 + tier * 0.00035,
      label: "piece",
      isStatic: Boolean(extra.isStatic),
    };
    const body = spec.shape === "circle"
      ? Matter.Bodies.circle(x, y, spec.radius || spec.displayWidth / 2, bodyOptions)
      : spec.shape === "rectangle"
        ? Matter.Bodies.rectangle(x, y, spec.displayWidth, spec.displayHeight, bodyOptions)
        : Matter.Bodies.fromVertices(x, y, [spec.vertices], bodyOptions, true, 0.01, 8);
    if (!body) return null;
    const center = spec.vertices ? centroid(spec.vertices) : { x: 0, y: 0 };
    body.plugin = {
      tier,
      spawnedAt: simTime,
      aboveSince: null,
      imageOffset: spec.imageOffset || { x: -center.x, y: -center.y },
    };
    Matter.World.add(engine.world, body);
    pieces.set(body.id, body);
    return body;
  }

  function resolve() {
    if (over || pending.length === 0) {
      pending.length = 0;
      return;
    }
    const live = [...pieces.values()];
    const model = live.map((body) => ({
      id: body.id,
      tier: body.plugin.tier,
      x: body.position.x,
      y: body.position.y,
    }));
    const pairs = [];
    for (const pair of pending) {
      const left = pieceRoot(pair.bodyA);
      const right = pieceRoot(pair.bodyB);
      if (!left || !right || left.id === right.id) continue;
      const supports = pair.collision && pair.collision.supports;
      const contact = supports && supports.length ? supports[0] : null;
      pairs.push([
        left.id,
        right.id,
        `merge-${left.id}-${right.id}-${simTime}`,
        contact ? contact.x : undefined,
        contact ? contact.y : undefined,
      ]);
    }
    pending.length = 0;
    const result = resolveMerges(model, pairs, options.tiers.length);
    if (result.removed.length === 0) return;
    score += result.score;
    for (const id of result.removed) {
      const body = pieces.get(id);
      if (!body) continue;
      pieces.delete(id);
      Matter.World.remove(engine.world, body);
    }
    for (const spawned of result.spawned) {
      addPiece(spawned.tier, spawned.x, spawned.y);
    }
  }

  function checkOver() {
    if (over) return;
    const snapshot = [...pieces.values()].map((body) => ({
      id: body.id,
      top: body.bounds.min.y,
      aboveSince: body.plugin.aboveSince,
    }));
    const marked = markOverflow(snapshot, lineY, simTime, OVERFLOW_GRACE_MS);
    for (const piece of marked.pieces) {
      const body = pieces.get(piece.id);
      if (body) body.plugin.aboveSince = piece.aboveSince;
    }
    if (marked.ended) over = true;
  }

  return {
    engine,
    width,
    height,
    lineY,
    wall,
    get score() {
      return score;
    },
    get over() {
      return over;
    },
    get simTime() {
      return simTime;
    },
    pieces() {
      return [...pieces.values()];
    },
    canDrop(now = simTime) {
      return !over && now >= dropLockedUntil;
    },
    drop(tier, x, now = simTime) {
      if (!this.canDrop(now)) return null;
      const spec = options.tiers[tier];
      const half = Math.max(spec.displayWidth, spec.displayHeight) / 2;
      const clamped = Math.max(wall + half, Math.min(width - wall - half, x));
      const body = addPiece(tier, clamped, options.spawnY ?? 36);
      if (!body) return null;
      dropLockedUntil = now + (options.dropCooldown ?? 280);
      return body;
    },
    step(dt) {
      Matter.Engine.update(engine, dt);
      simTime += dt;
      resolve();
      checkOver();
    },
    clearPieces() {
      for (const body of pieces.values()) Matter.World.remove(engine.world, body);
      pieces.clear();
      pending.length = 0;
      score = 0;
      over = false;
      simTime = 0;
      dropLockedUntil = 0;
    },
  };
}
