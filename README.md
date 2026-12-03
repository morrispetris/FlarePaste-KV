# FlarePaste-KV

A pastebin-like app for Cloudflare Workers using **Workers KV only**.
No R2 (so no R2 activation / payment method), no D1, no build step, single file.

FlareDrive is a file drive, not a pure pastebin: drag-drop / large files / folders /
thumbnails on Pages + R2. If you only need text/code/log sharing, KV is enough.

## Limits (by design)
- 2 MiB per paste in this code (KV itself allows 25 MiB values — raise `MAX_BYTES` if needed)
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
