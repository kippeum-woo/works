import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../server/start.js";

test("game server serves the phone page and reports a missing photo API", async () => {
  const server = createApp({ photoApiUrl: "" });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /The Fall/);
    const join = await fetch(`${base}/join/123456`);
    assert.equal(join.status, 200);
    assert.match(await join.text(), /Photograph object/);
    const session = await fetch(`${base}/sessions`, { method: "POST" });
    assert.equal(session.status, 503);
    const qr = await fetch(`${base}/qr.svg?text=${encodeURIComponent(`${base}/join/123456`)}`);
    assert.equal(qr.status, 200);
    assert.match(await qr.text(), /<svg/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("cutout route returns the segmented image and rejects a non-image", async () => {
  const server = createApp({
    photoApiUrl: "",
    segment: async () => Buffer.from([137, 80, 78, 71]),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const rejected = await fetch(`${base}/cutout`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "nope",
    });
    assert.equal(rejected.status, 415);
    const cutout = await fetch(`${base}/cutout`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: Buffer.from([1, 2, 3]),
    });
    assert.equal(cutout.status, 200);
    assert.equal(cutout.headers.get("content-type"), "image/png");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
