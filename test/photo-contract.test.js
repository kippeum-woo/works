import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import { createApp } from "../server/start.js";

const entry = process.env.PHOTO_SERVER_ENTRY;

test("live session photo reaches the game origin", { skip: entry ? false : "PHOTO_SERVER_ENTRY is not set" }, async () => {
  const assetDir = fs.mkdtempSync(path.join(os.tmpdir(), "suika-assets-"));
  const photoPort = await freePort();
  const child = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(photoPort),
      ASSET_DIR: assetDir,
    },
    stdio: "ignore",
  });
  const server = createApp({ photoApiUrl: `http://127.0.0.1:${photoPort}` });
  try {
    await waitFor(`http://127.0.0.1:${photoPort}/health`);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const created = await fetch(`${base}/sessions`, { method: "POST" });
    assert.equal(created.status, 201);
    const session = await created.json();
    assert.match(session.code, /^\d{6}$/);
    const missing = await fetch(`${base}/sessions/000000`);
    assert.equal(missing.status, 404);

    const events = await fetch(`${base}/sessions/${session.code}/events`);
    assert.equal(events.status, 200);
    const reader = events.body.getReader();
    const rejected = await fetch(`${base}/sessions/${session.code}/photos`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: png(8, 8, [20, 90, 160, 255]),
    });
    assert.equal(rejected.status, 415);

    const packed = multipart(png(8, 8, [20, 90, 160, 255]));
    const photo = await fetch(`${base}/sessions/${session.code}/photos`, {
      method: "POST",
      headers: packed.headers,
      body: packed.body,
    });
    assert.equal(photo.status, 201);
    const saved = await photo.json();
    const text = await readEvent(reader);
    assert.match(text, new RegExp(saved.id));
    const image = await fetch(`${base}/assets/${saved.id}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    await reader.cancel();
  } finally {
    await new Promise((resolve) => server.close(resolve));
    child.kill("SIGTERM");
  }
});

function multipart(file) {
  const boundary = "----suika";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="object.png"\r\nContent-Type: image/png\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([head, file, tail]),
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
  };
}

function png(width, height, color) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) color.forEach((value, index) => {
      raw[row + 1 + x * 4 + index] = value;
    });
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4);
  data.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])), 8 + data.length);
  return out;
}

function freePort() {
  return import("node:net").then(
    (net) =>
      new Promise((resolve, reject) => {
        const server = net.createServer();
        server.listen(0, "127.0.0.1", () => {
          const { port } = server.address();
          server.close(() => resolve(port));
        });
        server.on("error", reject);
      }),
  );
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // booting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("photo server did not start");
}

async function readEvent(reader) {
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
    if (text.includes("event: photo")) return text;
  }
  return text;
}
