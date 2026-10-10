# Preview

The game screen and phone capture page are served by one Node process. Photo upload, live sessions, and saved assets are proxied to the Fruit Merge photo server. Do not start a second public port for that API.

## Dependency setup

```bash
npm install
```

## Required services

The photo session API from Fruit Merge must be reachable. Either set `PHOTO_API_URL` to a running server, or set `PHOTO_SERVER_ENTRY` to that server's `src/index.js` so this process can spawn it.

## Environment prerequisites

- `HOST` — bind address. Use `127.0.0.1`.
- `PORT` — listen port for the game UI.
- `PHOTO_API_URL` — origin of the photo session server. Omit when `PHOTO_SERVER_ENTRY` is set.
- `PHOTO_SERVER_ENTRY` — optional path to the photo server entrypoint to spawn.
- `ASSET_DIR` — asset directory passed to a spawned photo server.
- `PHOTO_PORT` — unused; a spawned photo server gets an ephemeral port.
- `CUTOUT_MODEL` — optional `small` (default) or `medium`. Object cutouts use the IMG.LY model in `node_modules`, not the photo background color.

## Startup commands

From this repository:

```bash
env HOST=127.0.0.1 PORT=<port> PHOTO_API_URL=http://127.0.0.1:<photo-port> node server/start.js
```

The process stays in the foreground and binds `127.0.0.1` only.

## Host, port, and networking

Bind `127.0.0.1` and the reserved Preview port. The phone join URL is this origin plus `/join/<code>`, not the photo server origin. `/sessions` and `/assets` are proxied, including the event stream.

## Verification

`GET /health` returns `{"ok":true}`. `npm test` covers cutouts, outline collision, merge rules, overflow, and the photo proxy when `PHOTO_SERVER_ENTRY` is set.

## Quirks and troubleshooting

A 503 `photo_api_unavailable` means the photo server is not running or `PHOTO_API_URL` is wrong. The game page Retry session button creates a new live session after it is back. The first object cutout loads the local segmentation model and can take several seconds. `POST /cutout` must be served by this process, so a server change needs a preview restart.
