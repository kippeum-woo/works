import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import zlib from "node:zlib";
import sharp from "sharp";
import { segmentPhoto } from "../src/segment.js";

test("object model removes a noisy background the corner-color method cannot", async () => {
  const input = png(160, 160, (x, y) => {
    const background = [40 + (x % 17) * 8, 80 + (y % 13) * 6, 30 + ((x + y) % 11) * 10];
    const dx = x - 80;
    const dy = y - 78;
    if ((dx * dx) / 36 ** 2 + (dy * dy) / 28 ** 2 <= 1) return [210, 48, 36, 255];
    return [...background, 255];
  });
  fs.mkdirSync("/tmp/suika-shots", { recursive: true });
  fs.writeFileSync("/tmp/suika-shots/cutout-before.png", input);
  const output = await segmentPhoto(input, "image/png");
  fs.writeFileSync("/tmp/suika-shots/cutout-after.png", output);
  const { data, info } = await sharp(output).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let center = 0;
  let corners = 0;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const alpha = data[(y * info.width + x) * 4 + 3];
      const dx = x - info.width / 2;
      const dy = y - info.height / 2;
      if ((dx * dx) / 18 ** 2 + (dy * dy) / 14 ** 2 <= 1 && alpha > 128) center += 1;
      if (x < 6 && y < 6 && alpha < 16) corners += 1;
    }
  }
  assert.ok(center > 200, `object center should remain, got ${center}`);
  assert.ok(corners > 20, `noisy corner should be transparent, got ${corners}`);
});

function png(width, height, paint) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      const color = paint(x, y);
      const offset = y * (width * 4 + 1) + 1 + x * 4;
      raw[offset] = color[0];
      raw[offset + 1] = color[1];
      raw[offset + 2] = color[2];
      raw[offset + 3] = color[3];
    }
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
