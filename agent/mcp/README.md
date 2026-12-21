# Aviation MCP

Requires Node 22.19+ and npm. From this checkout build a local package with `cd agent && node mcp/pack.mjs .`. This produces `icerx-aviation-mcp-2.1.0.tgz`; it does not publish anything to npm.

Use this MCP client command and arguments for a local tarball:

```json
{"command":"npx","args":["--yes","--package=/absolute/path/icerx-aviation-mcp-2.1.0.tgz","aviation-mcp","--offline"]}
```

Alternatively install the local tarball into a project and run `node_modules/.bin/aviation-mcp`. Initial installation may download the Node dependencies. Once installed, `--offline` makes no network requests and does not need a model, API key, or Python. Stdout is reserved for the MCP protocol during service operation.

Without `--offline`, startup probes `/healthz` for at most 1.2 seconds at `http://127.0.0.1:8000` by default. Set `AVIATION_DATA_BASE_URL` or add `--data-url=https://your-configured-origin.example` to explicitly choose another origin. If the probe fails, the server uses the bundled OurAirports national aggregate edition. It does not silently substitute that edition for failed tool requests after selecting the service.

The offline edition includes the public national coverage aggregates, acquisition time, and source hash from the checked-in demonstration. It also includes the verified frozen NOAA contiguous-U.S. monthly mean temperatures for 2020–2024, labeled `frozen_demo` with the original source, acquisition time, and hash. This is historical regional context, not airport weather or a forecast. Missing countries, archive editions, and commercial service results report unavailable rather than guessing. Inventory flags do not measure flight activity, passenger volume, safety, or airport operating status. See [OurAirports data](https://ourairports.com/data/) and [its data dictionary](https://ourairports.com/help/data-dictionary.html).
