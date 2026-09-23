# Goose On Lens Vision Worker

This Worker is the thin vision boundary for the Goose On Lens Beta. It accepts one compressed image as `multipart/form-data`, calls Cloudflare Workers AI, validates the model output, and returns a small canonical JSON object. It does not use R2, D1, KV, a database, or image persistence.

## Model and required account action

The configured model is `@cf/meta/llama-3.2-11b-vision-instruct`. Cloudflare requires the account owner to accept Meta's License and Acceptable Use Policy before the first inference. Do that from the Cloudflare account before running real inference. Do not add an API token to this repository or the browser app.

## Local checks

```bash
npm ci
npm test
npm run typecheck
```

`wrangler dev` uses the account's Workers AI binding and can incur Workers AI usage. It therefore requires Cloudflare authentication and license acceptance; contract tests use a mocked `env.AI.run` instead.

## Deploy later

```bash
npx wrangler login
npm run deploy
```

After deployment, set the public frontend build variable to the Worker URL, for example:

```bash
VITE_LENS_WORKER_URL=https://goose-on-lens-vision.<subdomain>.workers.dev
```

The frontend automatically appends `/recognize` when the configured URL has no path. The Worker allows the production origin `https://cecilia-huu.github.io` and local `localhost` / `127.0.0.1` development origins only.
