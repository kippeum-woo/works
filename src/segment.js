import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { removeBackground } from "@imgly/background-removal-node";

const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve("@imgly/background-removal-node"));
const publicPath = `${pathToFileURL(dist).href}/`;
const model = process.env.CUTOUT_MODEL === "medium" ? "medium" : "small";

let tail = Promise.resolve();

export function segmentPhoto(bytes, contentType = "image/png") {
  const run = tail.then(() => segmentNow(bytes, contentType));
  tail = run.then(
    () => {},
    () => {},
  );
  return run;
}

async function segmentNow(bytes, contentType) {
  const type = contentType.split(";")[0].trim().toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp"].includes(type)) {
    const error = new Error("unsupported_media_type");
    error.status = 415;
    throw error;
  }
  const prepared = await sharp(bytes, { failOn: "none" })
    .rotate()
    .resize({ width: 768, height: 768, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  const blob = await removeBackground(new Blob([prepared], { type: "image/png" }), {
    publicPath,
    model,
    output: { format: "image/png", type: "foreground" },
  });
  return Buffer.from(await blob.arrayBuffer());
}
