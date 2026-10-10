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
    assert.match(await home.text(), /Suika/);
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
