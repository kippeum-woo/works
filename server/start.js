import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { segmentPhoto } from "../src/segment.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

export function createApp(options = {}) {
  const photoApi = options.photoApiUrl || "";
  const clientRoot = path.join(root, "client");
  const srcRoot = path.join(root, "src");
  const vendor = {
    "/vendor/matter.js": path.join(root, "node_modules/matter-js/build/matter.js"),
    "/vendor/decomp.js": path.join(root, "node_modules/poly-decomp/build/decomp.js"),
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        return sendFile(res, path.join(clientRoot, "index.html"));
      }
      if (req.method === "GET" && (url.pathname === "/join" || url.pathname.startsWith("/join/"))) {
        return sendFile(res, path.join(clientRoot, "join.html"));
      }
      if (req.method === "GET" && url.pathname === "/health") {
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/cutout") {
        return handleCutout(req, res, options.segment || segmentPhoto);
      }
      if (req.method === "GET" && url.pathname === "/qr.svg") {
        const text = url.searchParams.get("text") || "";
        if (!text || text.length > 400) return sendJson(res, 400, { error: "bad_qr" });
        const svg = await QRCode.toString(text, { type: "svg", margin: 1, width: 196 });
        res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" });
        res.end(svg);
        return;
      }
      if (url.pathname === "/sessions" || url.pathname.startsWith("/sessions/") || url.pathname === "/assets" || url.pathname.startsWith("/assets/")) {
        return proxy(req, res, photoApi);
      }
      if (req.method === "GET" && vendor[url.pathname]) {
        return sendFile(res, vendor[url.pathname]);
      }
      if (req.method === "GET" && url.pathname.startsWith("/client/")) {
        const file = safeJoin(clientRoot, url.pathname.slice("/client/".length));
        if (!file) return sendJson(res, 404, { error: "not_found" });
        return sendFile(res, file);
      }
      if (req.method === "GET" && url.pathname.startsWith("/src/")) {
        const file = safeJoin(srcRoot, url.pathname.slice("/src/".length));
        if (!file) return sendJson(res, 404, { error: "not_found" });
        return sendFile(res, file);
      }
      sendJson(res, 404, { error: "not_found" });
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: "internal_error" });
    }
  });
}

async function handleCutout(req, res, segment) {
  try {
    const type = (req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (!["image/png", "image/jpeg", "image/webp"].includes(type)) {
      return sendJson(res, 415, { error: "unsupported_media_type" });
    }
    const body = await readLimited(req, 8 * 1024 * 1024);
    if (!body.length) return sendJson(res, 400, { error: "photo_required" });
    const png = await segment(body, type);
    res.writeHead(200, {
      "Content-Type": "image/png",
      "Content-Length": png.length,
      "Cache-Control": "no-store",
    });
    res.end(png);
  } catch (error) {
    if (!res.headersSent) sendJson(res, error.status || 500, { error: error.message || "cutout_failed" });
  }
}

function readLimited(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error("too_large");
        error.status = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function proxy(req, res, photoApi) {
  if (!photoApi) return sendJson(res, 503, { error: "photo_api_unavailable" });
  const target = new URL(req.url || "/", photoApi);
  const lib = target.protocol === "https:" ? https : http;
  const headers = { ...req.headers, host: target.host };
  const preq = lib.request(target, { method: req.method, headers }, (pres) => {
    res.writeHead(pres.statusCode || 502, pres.headers);
    pres.pipe(res);
  });
  preq.on("error", () => {
    if (!res.headersSent) sendJson(res, 502, { error: "photo_api_unavailable" });
    else res.end();
  });
  req.pipe(preq);
}

function safeJoin(base, requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const full = path.resolve(base, decoded);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function sendFile(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return sendJson(res, 404, { error: "not_found" });
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    "Content-Type": types[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(file).pipe(res);
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function bootPhotoServer() {
  if (process.env.PHOTO_API_URL) return process.env.PHOTO_API_URL;
  const entry = process.env.PHOTO_SERVER_ENTRY;
  if (!entry) return "";
  const port = await listenPort();
  const assetDir = process.env.ASSET_DIR || path.join(root, "data", "assets");
  fs.mkdirSync(assetDir, { recursive: true });
  const child = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      ASSET_DIR: assetDir,
    },
    stdio: "inherit",
  });
  const stop = () => {
    if (!child.killed) child.kill("SIGTERM");
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  const url = `http://127.0.0.1:${port}`;
  const ready = await waitFor(url);
  if (!ready) {
    stop();
    throw new Error("photo server did not become ready");
  }
  return url;
}

function listenPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
    server.on("error", reject);
  });
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) return true;
    } catch {
      // still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const photoApiUrl = await bootPhotoServer();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "127.0.0.1";
  const server = createApp({ photoApiUrl });
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.timeout = 0;
  server.listen(port, host, () => {
    process.stdout.write(`listening on ${host}:${port}\n`);
  });
}
