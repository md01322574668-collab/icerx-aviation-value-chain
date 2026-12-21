# ICERX Aviation web terminal

The web terminal is a dependency-light Vite + TypeScript app. It uses a renderer,
two bundled JSON artifacts and, optionally, the same-origin Pi Agent endpoint.

```sh
npm ci
npm test
npm run dev
```

The root page loads the frozen OurAirports **national aggregates** from
`public/demo/coverage.json`, not individual records. Compare up to six of the
bundled 16 countries, choose a metric, and check its exact table values. The
frozen edition, source retrieval timestamp, original CSV SHA-256 and import
audit are always visible in the provenance inspector. The audit describes the
original full intake, not just this public subset. The qualitative graph reads
`public/demo/value-chain.json`. Its seven stages and equal-width links are a
relationship framework, not a flow diagram or financial estimates.

## No-key replay and live research

No-key replay runs only on the bundled artifacts. It formats selected aggregates
or explains the declared methodology; it never sends the question to a model.
The Pi Agent tab is separate and uses `POST /api/chat/stream`. The stream
contains explicit workflow stages followed by a result or a typed failure.
Errors never silently switch modes. Mobile devices show the same country data,
chart and provenance; the relationship diagram scrolls within its frame, and
the relationship list is also available as text.

The Vite development and preview servers proxy `/api` to `127.0.0.1:8787`
without changing Origin/Host behavior. Consult the root documentation for
configuring Pi Agent. Export rendered reports in Markdown or JSON, or save a
PDF through your browser's **Print / PDF** dialog. The exports mark replay and
actual Agent results differently.

## Static preview under a project subpath

```sh
VITE_BASE_PATH=/icerx-aviation-value-chain/ VITE_STATIC_PREVIEW=1 npm run build
```

Deploy the generated `dist/` to that exact path. Demo files and static code
respect the Vite base; `VITE_STATIC_PREVIEW=1` disables the Agent health check
and live submission. For a same-origin native/Compose build, omit both variables
so the app mounts at `/` and can connect to `/api`. Do not place keys in Vite
environment variables.

The project intentionally exposes no aircraft locations, individual facilities,
routes, traffic, safety assessments, operational information or financial flows.
