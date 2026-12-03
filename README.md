# FlarePaste-KV

A pastebin-like app for Cloudflare Workers using **Workers KV only**.
No R2 (so no R2 activation / payment method), no D1, no build step, single file.

FlareDrive is a file drive, not a pure pastebin: drag-drop / large files / folders /
thumbnails on Pages + R2. If you only need text/code/log sharing, KV is enough.

## Images
Small images up to 2 MiB work too, stored in KV as raw bytes (no base64, no R2):
- GUI: drag & drop an image, pick it with *Open file…*, or paste one from the clipboard
- API: `POST /api/upload` with multipart form field `file` (plus optional `ttl_seconds` / `custom_id`)
- curl: `curl --data-binary @pic.png -H 'Content-Type: image/png' https://YOUR_WORKER.workers.dev/`
- Allowed formats: PNG, JPEG, GIF, WebP, AVIF, BMP, ICO — the magic bytes are checked,
  the declared type is not trusted. **SVG is not allowed** (it can carry script).
- View page shows the image with its real dimensions; `/raw/:id` serves the original
  bytes with the correct `Content-Type` (`?dl=1` downloads), so links work as hotlinks.

## Limits (by design)
- 2 MiB per paste **or image** in this code (KV itself allows 25 MiB values — raise `MAX_BYTES` if needed)
- KV free tier: 1 GB storage, 100k reads/day, 1k writes/deletes/day
- No folders, no large-file / multipart upload, no thumbnails — that's what R2 was for

## Deploy — dashboard (no CLI)
1. Cloudflare Dashboard → Storage & Databases → KV → Create namespace `PASTES`
2. Workers & Pages → Create Worker → paste all of `worker.js` → Deploy
3. That Worker → Settings → Bindings → Add → KV namespace: variable name `PASTES`, select the namespace
4. (Optional) Settings → Variables and Secrets → add secret `CREATE_TOKEN` to require
   header `X-Create-Token: <token>` for creating pastes. Reading stays public.

## Deploy — wrangler
```bash
npx wrangler kv namespace create PASTES   # put the id in wrangler.toml
npx wrangler deploy
```

## GUI
Open `/` in a browser — everything is in the single `worker.js`, no assets to host:
- Editor with line numbers, Tab support, live line/byte count
- Drag & drop a text file or small image (or *Open file…*), paste an image from the clipboard, up to 2 MiB; image uploads show a preview in the result card
- Expiry presets (never / 10 min / 1 h / 1 day / 7 days / 30 days) and custom ID
- After creating: copyable link, raw link, and delete token, plus *Delete now*
- *Recent pastes in this browser* list (localStorage only — nothing is listed server-side)
- Paste view page: line numbers, Copy, Raw, Download .txt, wrap toggle, delete-with-token form
- Light/dark theme (follows your system, toggle in the header)
- If `CREATE_TOKEN` is set on the Worker, enter it in the GUI's *Create token* field

## Use
```bash
echo hello | curl --data-binary @- https://YOUR_WORKER.workers.dev/
# -> https://YOUR_WORKER.workers.dev/Ab3xY9

curl https://YOUR_WORKER.workers.dev/raw/Ab3xY9

# JSON + expiry (seconds, >=60) + custom id
curl -X POST https://YOUR_WORKER.workers.dev/api/create \
  -H 'content-type: application/json' \
  -d '{"content":"hi","ttl_seconds":86400,"custom_id":"my-note"}'

# delete (token is returned in X-Delete-Token header on creation)
curl -X DELETE -H 'X-Delete-Token: TOKEN' https://YOUR_WORKER.workers.dev/api/Ab3xY9
```
Web UI: open `/`, paste, Create. View page at `/:id`, raw at `/raw/:id`.
