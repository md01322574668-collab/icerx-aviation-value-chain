"""Export the reviewed value-chain graph and/or FastAPI's current OpenAPI contract."""
import argparse
import json
from pathlib import Path

from icerx_data.api.app import app
from icerx_data.domain.value_chain import civilian_value_chain


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-graph", action="store_true", help="regenerate the checked-in offline graph")
    parser.add_argument("--openapi", type=Path, help="export OpenAPI JSON for TypeScript SDK generators")
    args = parser.parse_args()
    if not args.write_graph and not args.openapi:
        parser.error("choose --write-graph and/or --openapi FILE")
    if args.write_graph:
        path = Path(__file__).resolve().parents[1] / "web/public/demo/value-chain.json"
        graph = civilian_value_chain().model_dump(mode="json")
        path.write_text(json.dumps(graph, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Exported {len(graph['nodes'])} qualitative segments.")
    if args.openapi:
        args.openapi.write_text(json.dumps(app.openapi(), indent=2) + "\n", encoding="utf-8")
        print(f"Exported {len(app.openapi()['paths'])} FastAPI paths.")


if __name__ == "__main__":
    main()
