# Aviation research console

Requires Node 20.19+ or 22.12+.

```sh
npm ci
npm run dev
npm run build
```

The development and preview servers forward relative `/api` requests to the backend at `127.0.0.1:8787`. Serve `dist/` in production and reverse-proxy `/api/` to the backend on the same public origin. The browser never needs model provider credentials.

Choose a sample to edit it in the question field; nothing is sent until you submit. Answer and source details are displayed as text, and only valid HTTPS evidence links without URL credentials are clickable. Cancel aborts the browser request; it does not promise that upstream computation has stopped.
