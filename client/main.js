import { centroid, outlineVertices, scaleVertices } from "/src/contour.js";
import { maskFromRGBA } from "/src/cutout.js";
import {
  addDistinct,
  fitAspect,
  moveItem,
  removeAt,
  takeDrop,
  tierSize,
} from "/src/rules.js";
import { createWorld } from "/src/world.js";

const Matter = globalThis.Matter;
const decomp = globalThis.decomp;
const board = document.querySelector("#board");
const ctx = board.getContext("2d");
const panel = document.querySelector("#panel");
const scoreEl = document.querySelector("#score");
const gameOver = document.querySelector("#game-over");
const finalScore = document.querySelector("#final-score");
const restart = document.querySelector("#restart");
const changePieces = document.querySelector("#change-pieces");

const state = {
  code: "",
  joinUrl: "",
  sessionError: "",
  assets: [],
  previewId: null,
  sequence: [],
  phase: "setup",
  score: 0,
  aimX: 190,
  queue: [0],
  world: null,
  tiers: [],
};

const SHAPES = [
  { shape: "circle", color: "#e85d4c" },
  { shape: "rectangle", color: "#e6a23c" },
  { shape: "circle", color: "#7eb36a" },
  { shape: "rectangle", color: "#5aa7c9" },
  { shape: "circle", color: "#c46bd4" },
  { shape: "rectangle", color: "#f2d27a" },
];

boot();
startSimple();
restart.addEventListener("click", onRestart);
changePieces.addEventListener("click", onChangePieces);
board.addEventListener("pointermove", onAim);
board.addEventListener("pointerdown", onDrop);

async function boot() {
  state.sessionError = "";
  render();
  try {
    const response = await fetch("/sessions", { method: "POST" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "session_failed");
    state.code = body.code;
    state.joinUrl = `${location.origin}/join/${body.code}`;
    listen(body.code);
    await loadAssets();
    setInterval(() => loadAssets(), 2000);
  } catch {
    state.sessionError = "The photo session server is unavailable.";
  }
  render();
}

function listen(code) {
  const events = new EventSource(`/sessions/${code}/events`);
  events.addEventListener("photo", (event) => {
    const data = JSON.parse(event.data);
    rememberAsset(data);
    render();
    if (!state.previewId) prepare(data.id);
  });
}

async function loadAssets() {
  const response = await fetch("/assets");
  if (!response.ok) return;
  const body = await response.json();
  let fresh = null;
  for (const asset of body.assets || []) {
    if (!state.assets.some((item) => item.id === asset.id)) fresh = asset;
    rememberAsset(asset);
  }
  if (fresh && !state.previewId) prepare(fresh.id);
}

function rememberAsset(asset) {
  if (!asset || !asset.id || state.assets.some((item) => item.id === asset.id)) return;
  state.assets.unshift({
    id: asset.id,
    url: `/assets/${asset.id}`,
    status: "new",
    attempt: 0,
  });
}

async function prepare(id) {
  const asset = state.assets.find((item) => item.id === id);
  if (!asset || asset.status === "processing") return;
  if (asset.status === "preview") {
    state.previewId = id;
    render();
    return;
  }
  if (asset.status === "ready") return;
  asset.status = "processing";
  asset.error = "";
  state.previewId = id;
  render();
  try {
    const result = await cutoutFromAsset(asset.url);
    if (!result.ok) {
      asset.status = "failed";
      asset.error = "The cutout was empty. Retry, or photograph the object again.";
      asset.cutout = null;
    } else {
      asset.status = "preview";
      asset.cutout = result;
      asset.error = "";
    }
  } catch {
    asset.status = "failed";
    asset.error = "The object cutout failed. Retry, or photograph it again.";
  }
  render();
}

async function cutoutFromAsset(url) {
  const source = await fetch(url);
  if (!source.ok) throw new Error("image");
  const type = source.headers.get("content-type") || "image/jpeg";
  const cutout = await fetch("/cutout", {
    method: "POST",
    headers: { "Content-Type": type },
    body: await source.blob(),
  });
  if (!cutout.ok) throw new Error("cutout_failed");
  const image = await loadImage(URL.createObjectURL(await cutout.blob()));
  return cutoutFromAlpha(image);
}

function cutoutFromAlpha(image) {
  const max = 480;
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const imageData = context.getImageData(0, 0, width, height);
  let opaque = 0;
  for (let i = 3; i < imageData.data.length; i += 4) {
    if (imageData.data[i] >= 16) opaque += 1;
  }
  if (opaque < 80) return { ok: false, reason: "empty_cutout" };
  const trimmed = trimToOpaque(imageData.data, width, height);
  if (!trimmed) return { ok: false, reason: "empty_cutout" };
  const mask = maskFromRGBA(trimmed.rgba, trimmed.width, trimmed.height);
  const vertices = outlineVertices(mask, trimmed.width, trimmed.height);
  return {
    ok: true,
    url: rasterUrl(trimmed.rgba, trimmed.width, trimmed.height),
    width: trimmed.width,
    height: trimmed.height,
    vertices,
    aspect: trimmed.width / trimmed.height,
  };
}

function trimToOpaque(rgba, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] < 16) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return null;
  minX = Math.max(0, minX - 1);
  minY = Math.max(0, minY - 1);
  maxX = Math.min(width - 1, maxX + 1);
  maxY = Math.min(height - 1, maxY + 1);
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y += 1) {
    const src = ((y + minY) * width + minX) * 4;
    out.set(rgba.subarray(src, src + tw * 4), y * tw * 4);
  }
  return { rgba: out, width: tw, height: th };
}

function rasterUrl(rgba, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return canvas.toDataURL("image/png");
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = url;
  });
}

function confirmCutout(id) {
  const asset = state.assets.find((item) => item.id === id);
  if (!asset || !asset.cutout) return;
  asset.status = "ready";
  state.previewId = null;
  render();
}

function retake(id) {
  const asset = state.assets.find((item) => item.id === id);
  if (!asset) return;
  asset.status = "rejected";
  asset.cutout = null;
  state.previewId = null;
  state.sequence = state.sequence.filter((item) => item !== id);
  render();
}

function retryCutout(id) {
  const asset = state.assets.find((item) => item.id === id);
  if (!asset) return;
  asset.attempt += 1;
  prepare(id);
}

function startSimple() {
  if (state.phase === "play") return;
  state.tiers = SHAPES.map((item, index) => {
    const size = tierSize(index, SHAPES.length);
    const displayWidth = item.shape === "rectangle" ? size * 1.15 : size;
    const displayHeight = item.shape === "rectangle" ? size * 0.72 : size;
    return {
      shape: item.shape,
      color: item.color,
      displayWidth,
      displayHeight,
      radius: size / 2,
      image: shapeSprite(item.shape, item.color, displayWidth, displayHeight),
      url: "",
      imageOffset: { x: 0, y: 0 },
    };
  });
  state.tiers.forEach((tier) => {
    tier.url = tier.image.toDataURL();
  });
  state.queue = [0];
  state.score = 0;
  state.phase = "play";
  state.world = createWorld(Matter, {
    decomp,
    width: board.width,
    height: board.height,
    lineY: 86,
    spawnY: 42,
    tiers: state.tiers,
  });
  gameOver.classList.add("hidden");
  render();
  requestAnimationFrame(frame);
}

function shapeSprite(shape, color, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const context = canvas.getContext("2d");
  context.fillStyle = color;
  if (shape === "circle") {
    context.beginPath();
    context.arc(width / 2, height / 2, Math.min(width, height) / 2 - 1, 0, Math.PI * 2);
    context.fill();
  } else {
    context.fillRect(1, 1, width - 2, height - 2);
  }
  return canvas;
}

function startRound() {
  if (state.sequence.length < 2 || state.phase === "play") return;
  const count = state.sequence.length;
  state.tiers = state.sequence.map((id, index) => {
    const asset = state.assets.find((item) => item.id === id);
    const size = tierSize(index, count);
    const fitted = fitAspect(asset.cutout.aspect, size);
    const vertices = scaleVertices(
      asset.cutout.vertices,
      asset.cutout.width,
      asset.cutout.height,
      fitted.width,
      fitted.height,
    );
    const center = centroid(vertices);
    return {
      id,
      image: null,
      url: asset.cutout.url,
      vertices,
      displayWidth: fitted.width,
      displayHeight: fitted.height,
      imageOffset: { x: -center.x, y: -center.y },
      size,
    };
  });
  state.queue = [pickTier(count)];
  state.world = createWorld(Matter, {
    decomp,
    width: board.width,
    height: board.height,
    lineY: 86,
    spawnY: 42,
    tiers: state.tiers,
  });
  state.phase = "play";
  state.score = 0;
  Promise.all(state.tiers.map((tier) => loadImage(tier.url).then((image) => {
    tier.image = image;
  }))).then(render);
  render();
  requestAnimationFrame(frame);
}

function onRestart() {
  if (!state.world) return;
  state.world.clearPieces();
  state.score = 0;
  state.phase = "play";
  state.queue = [pickTier(state.tiers.length)];
  gameOver.classList.add("hidden");
  render();
}

function onChangePieces() {
  if (state.world) state.world.clearPieces();
  state.world = null;
  state.phase = "setup";
  state.score = 0;
  gameOver.classList.add("hidden");
  render();
}

function onAim(event) {
  const rect = board.getBoundingClientRect();
  state.aimX = ((event.clientX - rect.left) / rect.width) * board.width;
  if (state.phase === "play") draw();
}

function onDrop(event) {
  if (state.phase !== "play" || !state.world || !state.world.canDrop()) return;
  onAim(event);
  const taken = takeDrop(state.queue);
  const body = state.world.drop(taken.tier, state.aimX);
  if (!body) return;
  board.dataset.lastDrop = String(taken.tier);
  state.queue = [pickTier(state.tiers.length)];
  render();
}

function pickTier(count) {
  let total = 0;
  for (let i = 0; i < count; i += 1) total += count - i;
  let roll = Math.random() * total;
  for (let i = 0; i < count; i += 1) {
    roll -= count - i;
    if (roll <= 0) return i;
  }
  return 0;
}

let last = 0;
function frame(now) {
  if (state.phase === "setup" || !state.world) return;
  const dt = Math.min(32, now - last || 16);
  last = now;
  state.world.step(dt);
  state.score = state.world.score;
  if (state.world.over && state.phase === "play") {
    state.phase = "over";
    finalScore.textContent = String(state.score);
    gameOver.classList.remove("hidden");
  }
  scoreEl.textContent = String(state.score);
  draw();
  if (state.phase === "play" || state.phase === "over") requestAnimationFrame(frame);
}

function draw() {
  const world = state.world;
  ctx.clearRect(0, 0, board.width, board.height);
  ctx.fillStyle = "#1a120f";
  ctx.fillRect(0, 0, board.width, board.height);
  ctx.strokeStyle = "#8a6a52";
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 70, board.width - 36, board.height - 88);
  ctx.strokeStyle = "#ff5d6c";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(26, 86);
  ctx.lineTo(board.width - 26, 86);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#ff5d6c";
  ctx.font = "14px sans-serif";
  ctx.fillText("overflow", 28, 78);
  if (!world) {
    ctx.fillStyle = "#c8b6a6";
    ctx.font = "18px Georgia";
    ctx.fillText("Click the board to drop", 90, 280);
    return;
  }
  if (state.phase === "play") drawGhost();
  for (const body of world.pieces()) {
    const tier = state.tiers[body.plugin.tier];
    if (!tier || !tier.image) continue;
    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);
    ctx.translate(body.plugin.imageOffset.x, body.plugin.imageOffset.y);
    ctx.drawImage(
      tier.image,
      -tier.displayWidth / 2,
      -tier.displayHeight / 2,
      tier.displayWidth,
      tier.displayHeight,
    );
    ctx.restore();
  }
}

function drawGhost() {
  const tier = state.tiers[state.queue[0]];
  if (!tier || !tier.image) return;
  const half = Math.max(tier.displayWidth, tier.displayHeight) / 2;
  const x = Math.max(28 + half, Math.min(board.width - 28 - half, state.aimX));
  ctx.globalAlpha = 0.85;
  ctx.drawImage(tier.image, x - tier.displayWidth / 2, 42 - tier.displayHeight / 2, tier.displayWidth, tier.displayHeight);
  ctx.globalAlpha = 1;
}

function render() {
  scoreEl.textContent = String(state.score);
  const frozen = state.phase === "play";
  const preview = state.assets.find((asset) => asset.id === state.previewId);
  const upcoming = state.tiers[state.queue[0]];
  panel.innerHTML = "";
  panel.append(sessionCard());
  panel.append(libraryCard());
  if (preview) panel.append(previewCard(preview));
  panel.append(sequenceCard(frozen));
  if (state.phase !== "setup") panel.append(nextCard(upcoming));
  bindPanel(frozen);
}

function sessionCard() {
  const card = el("section", "card");
  card.append(el("p", "eyebrow", "Live session"));
  if (state.sessionError) {
    card.append(el("p", "error", state.sessionError));
    const retry = el("button", "", "Retry session");
    retry.id = "retry-session";
    retry.type = "button";
    card.append(retry);
    return card;
  }
  if (!state.code) {
    card.append(el("p", "lede", "Starting a photo session…"));
    return card;
  }
  card.append(el("p", "code", state.code));
  const qr = document.createElement("img");
  qr.className = "qr";
  qr.alt = `QR code for session ${state.code}`;
  qr.src = `/qr.svg?text=${encodeURIComponent(state.joinUrl)}`;
  card.append(qr);
  card.append(el("p", "lede", "Scan the code or enter it on your phone. Photos show up here."));
  return card;
}

function libraryCard() {
  const card = el("section", "card");
  card.append(el("h2", "", "Photos"));
  if (state.assets.length === 0) {
    card.append(el("p", "lede", "No photos yet. Saved objects from earlier sessions appear here too."));
    return card;
  }
  const list = el("div", "library");
  for (const asset of state.assets) {
    const button = document.createElement("button");
    button.className = "thumb";
    button.type = "button";
    button.dataset.prepare = asset.id;
    button.disabled = asset.status === "processing";
    const img = document.createElement("img");
    img.src = asset.cutout ? asset.cutout.url : asset.url;
    img.alt = `Photo ${asset.id.slice(0, 8)}`;
    img.width = 72;
    img.height = 72;
    button.append(img);
    button.append(el("span", "lede", labelFor(asset)));
    list.append(button);
  }
  card.append(list);
  return card;
}

function previewCard(asset) {
  const card = el("section", "card");
  card.append(el("h2", "", "Cutout"));
  if (asset.status === "processing") {
    const row = el("div", "row");
    row.append(el("div", "spinner"));
    row.append(el("p", "lede", "Cutting out the object…"));
    card.append(row);
    return card;
  }
  if (asset.status === "failed") {
    card.append(el("p", "error", asset.error || "Background removal failed."));
    const retry = el("button", "", "Retry");
    retry.type = "button";
    retry.dataset.retry = asset.id;
    const again = el("button", "ghost", "Retake");
    again.type = "button";
    again.dataset.retake = asset.id;
    const row = el("div", "row");
    row.append(retry, again);
    card.append(row);
    return card;
  }
  if (asset.cutout) {
    const img = document.createElement("img");
    img.className = "preview";
    img.alt = "Cutout preview";
    img.src = asset.cutout.url;
    img.style.width = "180px";
    img.style.height = "auto";
    card.append(img);
    const confirm = el("button", "", "Use cutout");
    confirm.type = "button";
    confirm.dataset.confirm = asset.id;
    const again = el("button", "ghost", "Retake");
    again.type = "button";
    again.dataset.retake = asset.id;
    const row = el("div", "row");
    row.append(confirm, again);
    card.append(row);
  }
  return card;
}

function sequenceCard(frozen) {
  const card = el("section", "card");
  card.append(el("h2", "", "Merge order"));
  card.append(el("p", "lede", frozen
    ? "Sequence is locked until this round ends."
    : "Smallest tier first. Sizes follow the order, not the real object."));
  const list = el("div", "sequence");
  state.sequence.forEach((id, index) => {
    const asset = state.assets.find((item) => item.id === id);
    if (!asset || !asset.cutout) return;
    const size = tierSize(index, state.sequence.length);
    const fitted = fitAspect(asset.cutout.aspect, size * 0.55);
    const chip = el("div", "chip");
    chip.dataset.size = String(Math.round(size));
    chip.append(el("span", "lede", `Tier ${index + 1} · ${Math.round(size)}px`));
    const img = document.createElement("img");
    img.src = asset.cutout.url;
    img.alt = `Tier ${index + 1}`;
    img.style.width = `${fitted.width}px`;
    img.style.height = `${fitted.height}px`;
    chip.append(img);
    const up = el("button", "ghost", "Up");
    up.type = "button";
    up.dataset.move = String(index);
    up.dataset.delta = "-1";
    up.disabled = frozen;
    const down = el("button", "ghost", "Down");
    down.type = "button";
    down.dataset.move = String(index);
    down.dataset.delta = "1";
    down.disabled = frozen;
    const remove = el("button", "ghost", "Remove");
    remove.type = "button";
    remove.dataset.remove = String(index);
    remove.disabled = frozen;
    chip.append(up, down, remove);
    list.append(chip);
  });
  card.append(list);
  const ready = state.assets.filter((asset) => asset.status === "ready" && !state.sequence.includes(asset.id));
  const addRow = el("div", "row");
  for (const asset of ready) {
    const add = el("button", "", "Add");
    add.type = "button";
    add.dataset.add = asset.id;
    add.disabled = frozen;
    addRow.append(add);
  }
  if (ready.length) card.append(addRow);
  const shapes = el("button", "", "Play circles and rectangles");
  shapes.id = "play-shapes";
  shapes.type = "button";
  shapes.disabled = frozen;
  card.append(shapes);
  const start = el("button", "ghost", "Start cutouts");
  start.id = "start";
  start.type = "button";
  start.disabled = frozen || state.sequence.length < 2;
  card.append(start);
  return card;
}

function nextCard(upcoming) {
  const card = el("section", "card next");
  card.id = "next-piece";
  card.dataset.tier = upcoming ? String(state.queue[0]) : "";
  card.append(el("p", "eyebrow", "Next"));
  if (!upcoming) return card;
  const img = document.createElement("img");
  img.alt = `Next piece tier ${state.queue[0] + 1}`;
  img.src = upcoming.url;
  card.append(img);
  card.append(el("p", "lede", "This is the piece that drops next."));
  return card;
}

function bindPanel(frozen) {
  const retry = panel.querySelector("#retry-session");
  if (retry) retry.addEventListener("click", boot);
  panel.querySelectorAll("[data-prepare]").forEach((button) => {
    button.addEventListener("click", () => prepare(button.dataset.prepare));
  });
  panel.querySelectorAll("[data-confirm]").forEach((button) => {
    button.addEventListener("click", () => confirmCutout(button.dataset.confirm));
  });
  panel.querySelectorAll("[data-retake]").forEach((button) => {
    button.addEventListener("click", () => retake(button.dataset.retake));
  });
  panel.querySelectorAll("[data-retry]").forEach((button) => {
    button.addEventListener("click", () => retryCutout(button.dataset.retry));
  });
  panel.querySelectorAll("[data-add]").forEach((button) => {
    button.addEventListener("click", () => {
      state.sequence = addDistinct(state.sequence, button.dataset.add, frozen);
      render();
    });
  });
  panel.querySelectorAll("[data-move]").forEach((button) => {
    button.addEventListener("click", () => {
      state.sequence = moveItem(state.sequence, Number(button.dataset.move), Number(button.dataset.delta), frozen);
      render();
    });
  });
  panel.querySelectorAll("[data-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      state.sequence = removeAt(state.sequence, Number(button.dataset.remove), frozen);
      render();
    });
  });
  const shapes = panel.querySelector("#play-shapes");
  if (shapes) shapes.addEventListener("click", startSimple);
  const start = panel.querySelector("#start");
  if (start) start.addEventListener("click", startRound);
}

function labelFor(asset) {
  if (asset.status === "ready") return "Ready";
  if (asset.status === "failed") return "Failed";
  if (asset.status === "processing") return "Processing";
  if (asset.status === "preview") return "Preview";
  if (asset.status === "rejected") return "Retake";
  return "Prepare";
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
