# Aviation research agent

Run `npm ci` in this directory, or use `npm --prefix agent ci` from the repository
root. The agent reads only the national aggregate data API (default
`http://127.0.0.1:8000`) and connects to an explicitly configured model.

## HTTP

`POST /api/chat` returns JSON. `POST /api/chat/stream` takes the same
`{"question":"..."}` input and replies with server-sent events (SSE):

- `stage`: `{stage,message}` with lifecycle labels `planning`,
  `tool:country_coverage`, `tool:coverage_methodology`,
  `tool:edition_availability`, optional `review`, or `finalizing`.
- `result`: the same `{answer,evidence,mode}` payload as the JSON endpoint.
- `error`: the same `{error:{code,message}}` form. Invalid or rejected
  requests before SSE setup return regular non-2xx JSON instead.

This reports progress only, not hidden prompts, intermediate model text or private
reasoning. A response reaches `result` only after the usual evidence and optional
review checks. Configure proxies to leave `/api/chat/stream` unbuffered.

## Read-only MCP

Start the data service and set your MCP client's stdio launch command to `node`
with the absolute path to `agent/src/mcp-server.mjs` as the single argument.
After installing dependencies, the equivalent developer entry point is
`npm --prefix agent run mcp` (use the direct Node command in clients so npm's
banner does not reach the protocol stream).

The client may pass `AVIATION_DATA_BASE_URL` as trusted process environment. The
server advertises three bounded read-only tools: `country_coverage`,
`coverage_methodology`, `edition_availability`. These tools share the same
aggregate service and sanitization rules as the chat agent. MCP does not load
model credentials or require an AI provider; launch it with only the environment
it needs. The historical edition tool returns a limitation because no national
historical archive is configured. MCP is stdio rather than a public listener.

## Optional compatible model profiles

- **Local Ollama on the same host:** pick a local model that supports function
  tools; `config/research.ollama.example.json` uses `qwen3:8b` as an example.
  Export `AVIATION_OLLAMA_API_KEY=ollama` (only a placeholder for the loopback
  server, not a secret). Set `AVIATION_RESEARCH_CONFIG` to the absolute JSON
  profile path before starting the agent. The model call stays on the host;
  current aggregate source acquisition can still require internet. A container's
  loopback is its own namespace, not the host's Ollama instance.
- **Hosted DeepSeek:** use `config/research.deepseek.example.json` and set the
  server-only `AVIATION_DEEPSEEK_API_KEY` and `AVIATION_RESEARCH_CONFIG`. Verify
  model availability and billing before use. This sends the question and
  relevant tool results to the configured provider; no deployment enables it by default.

Custom model endpoints accept HTTPS or loopback HTTP only. No provider is
silently selected as a fallback. Model/server versions differ in tool calling
and streaming support; a model that does not successfully obtain evidence
cannot produce an accepted research answer.
