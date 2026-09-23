# Goose On / In-trip Decision

## Product

Goose On is an In-trip Decision Assistant. It does not rebuild an entire trip. When a plan changes during travel, it helps answer:

> What should I do next?

Core principle:

`Repair the gap, not the whole itinerary.`

Recommendation concept:

`Recommendation = Place × Me × Now`

The current demo includes the finished bilingual mobile experience, progressive context collection, rule-based decision engine, time-aware recommendations, map handoff, voice-input enhancement where supported, and Lens Beta with its local landmark data.

## Important

This project already has completed product design, UI design, copy, responsive behavior, and interaction logic. On a new AI Coding platform:

- Run the existing project first.
- Preserve the current pages, UI, spacing, colors, type, illustrations, and interactions.
- Do not generate a replacement interface.
- Do not redesign the visual system.
- Do not change the product positioning into a general trip planner or POI recommendation app.
- If the hosting environment differs, make only the smallest compatibility changes required to run it.

The app intentionally uses local mock data and a deterministic rule-based Decision Engine. It does not require an API key or backend. Do not invent external AI, Places, weather, route, or landmark APIs merely to run the current demo.

## Stack

- React 19
- TypeScript 5
- Vite 8
- Plain CSS
- Local SVG/PNG assets
- Node.js 22.13 or newer

## Run

Install dependencies from the lock file:

```bash
npm ci
```

Start the development server:

```bash
npm run dev
```

For a hosted/container environment that requires an externally reachable port:

```bash
npm run dev -- --host 0.0.0.0
```

Create a production build:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

Optional verification:

```bash
npm test
npm run lint
```

## Project entry points

- `index.html` — document entry
- `src/main.tsx` — React bootstrap
- `app/page.tsx` — main application shell and views
- `app/progressive-context.tsx` — progressive decision input flow
- `app/decision-*.ts` — context model, constraints, scoring, strategies, and result generation
- `app/globals.css` — complete visual system and responsive styles
- `public/assets/` — Goose logo and character illustrations
- `app/mock-data.ts` — local Lens Beta landmark content

The Vite asset base in this export is relative so the same UI can run at either a domain root or a platform-assigned sub-path.
