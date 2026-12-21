# Reviewer acceptance checklist

Use the fixed repository revision given in the handoff. The [public Pages
demo](https://md01322574668-collab.github.io/icerx-aviation-value-chain/) has no
model backend; the deployed revision may lag a source review.

## No-key view

1. Select Canada (CA) and Australia (AU) in the frozen OurAirports edition
   acquired 2026-12-21. Canada: **296 / 2,558 = 11.57%**. Australia:
   **159 / 2,684 = 5.92%**. These are scheduled-service flags divided by listed
   sites, not flights or passengers. Compare the chart with the provenance
   and a Markdown/JSON export.
2. Open the industry graph and focus a node. Confirm navigation or chart
   selection focuses the matching provenance and that the sourced relationship
   graph does not claim measured flow. Any numerical scenario is presented
   separately as assumptions, not as IATA/ICAO observed costs or margins.
3. In the research desk, run no-key replay. Confirm the label says it is not
   model output. On the Pages site, check that Pi Agent submission is disabled.
   Try a narrow mobile viewport and keyboard navigation.

## Model and service review

1. Start the data API and Agent locally. Choose a tool-capable provider in
   `agent/config/research.local.json`; keep credentials outside of Git.
   In addition to the provider/model ID, note whether a reviewer model is
   configured, and which secret-free runtime settings and timeout were used.
2. Ask the Canada/Australia question. Compare the answer to the **edition
   delivered by the tool**, which may be newer than the demo. Review the
   difference between retrieved time and event time.
3. Ask whether scheduled flags prove passenger traffic. Require a negative
   answer and a documented scope explanation, not an invented passenger
   estimate. Turn off the provider and verify the UI does not relabel replay
   as live output.
4. Test unusually slow model behavior before increasing the timeout. Earlier
   CPU-only local Qwen tests took roughly 43–58 seconds on a numeric case;
   the ordinary default is 45 seconds. Some valid local deployments therefore
   need a deliberate override and a separate latency benchmark.
5. Existing hosted verification covers tests, packaging and Compose. The
   live-source job is manually triggered; a green default workflow does not
   imply public upstream availability or actual-provider answer quality.
