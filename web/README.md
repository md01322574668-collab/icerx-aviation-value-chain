# ICERX Aviation web terminal

The terminal uses Vite, vanilla TypeScript and separately lazy-loaded Apache
ECharts SVG renderers. Run it against the bundled data without a model key:

```sh
npm ci
npm test
npm run dev
```

## Views and provenance

- **National coverage** compares up to six of the 16 countries in the frozen
  OurAirports aggregate artifact at `public/demo/coverage.json`. The exact
  data table remains available alongside the chart. The inspector shows the
  source timestamp, original file checksum and full-intake audit, not just
  the published country subset.
- **Qualitative value-chain map** reads `public/demo/value-chain.json`.
  Seven stages and equal-width links represent documented qualitative
  relationships, not amounts or relative strength. Native stage buttons
  and the relationship list work from a keyboard and remain available if
  the ECharts module or renderer cannot load. Select a stage or relationship
  to see its specific source notes.
- **Illustrative allocation** is separate from the qualitative map. Its Sankey
  reads the Python-generated `public/demo/economics.json`. Widths express a
  hypothetical baseline accounting allocation only, not actual fares,
  airline financials or estimates drawn from IATA. The table distinguishes
  baseline and stressed values; the inspector explains every assumption.
  This screen is read-only. Custom operator inputs are supported by the data
  API, not by the static chart.
- **Research** keeps deterministic no-key replay separate from live Pi Agent
  calls. Replay reads the local coverage edition; it makes no model call or
  live research API call. A configured Pi Agent can stream public workflow
  milestones, preliminary cited evidence and plain-text draft output from
  `POST /api/research/stream`. The previous `POST /api/chat/stream` is retried
  only when the new route returns 404 or 405. An error never swaps modes.
  Reports export Markdown or JSON, or print to PDF in a browser. Draft
  output is not exported as a final report.

The app publishes no individual sites, flight positions, routes, operational
information, passenger traffic or safety assessments. The underlying source
audit and references are available without implying complete country coverage.

## Static project path

```sh
VITE_BASE_PATH=/icerx-aviation-value-chain/ VITE_STATIC_PREVIEW=1 npm run build
```

Serve `dist/` under that exact prefix. Demo files and code chunks respect the
Vite base. Static preview disables the health probe and live submission.
For same-origin native/Compose use omit both variables and configure the Node
Agent, proxied at `/api`. Do not put secrets in Vite variables.

## Source layout

- `src/main.ts` wires startup without embedding business views.
- `src/state/`, `src/api/`, and `src/ui/` hold shared state, validated
  transport boundaries and small DOM/formatting helpers.
- `src/components/` contains independent view controllers and evidence
  rendering.
- `src/charts/` registers only Graph or Sankey, Tooltip and SVG. Chart runtime
  chunks load when the corresponding view is opened, not on initial coverage.
