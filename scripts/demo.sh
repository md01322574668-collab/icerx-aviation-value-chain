#!/usr/bin/env bash
# Run the static terminal without credentials or Python/Node backend services.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../web"
npm ci --no-audit --no-fund
npm run build
exec npm run preview -- --host 127.0.0.1 --port "${AVIATION_DEMO_PORT:-4173}" --strictPort
