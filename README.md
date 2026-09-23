# In-trip Decision · Gap Recovery

An AI product case study with a live, mobile-first travel prototype. When one itinerary stop becomes impossible, the product repairs only the gap before the next fixed anchor.

The public demo uses a self-consistent mocked Seville context and client-side state orchestration. It demonstrates the interaction model without pretending to be a live AI or mapping service.

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/in-trip-decision/`. Use `npm run build` for the production build.

## Online demo

[https://cecilia-huu.github.io/in-trip-decision/](https://cecilia-huu.github.io/in-trip-decision/)

Pushing to `main` triggers the GitHub Pages deployment workflow.

## Lens Beta vision service

The text-entry Lens and its three local landmark guides work without a backend. Photo recognition uses the independent Cloudflare Worker in `cloudflare-worker/`; the browser never receives a Cloudflare token.

For local frontend development, copy `.env.example` to an ignored `.env.local` and set the public Worker endpoint. For GitHub Pages, add the deployed endpoint as the repository variable `VITE_LENS_WORKER_URL`; the existing Pages workflow passes that public URL into the Vite build.

The Worker has its own install, test, typecheck, and deploy lifecycle. See `cloudflare-worker/README.md`. Real Workers AI inference requires Cloudflare authentication and one-time acceptance of the selected Meta model license; unit tests use a mocked AI binding and do not upload or persist a photo.
