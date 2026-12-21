"""Export the reviewed value-chain graph and/or FastAPI's current OpenAPI contract."""
import argparse
import json
from pathlib import Path

from icerx_data.api.app import app
from icerx_data.domain.value_chain import civilian_value_chain
from icerx_data.domain.economics import illustrative_scenario


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-graph", action="store_true", help="regenerate the checked-in offline graph")
    parser.add_argument("--write-economics", action="store_true", help="regenerate the clearly labelled hypothetical scenario")
    parser.add_argument("--openapi", type=Path, help="export OpenAPI JSON for TypeScript SDK generators")
    args = parser.parse_args()
    if not (args.write_graph or args.write_economics or args.openapi):
        parser.error("choose --write-graph, --write-economics, or --openapi FILE")
    if args.write_graph:
        path = Path(__file__).resolve().parents[1] / "web/public/demo/value-chain.json"
        graph = civilian_value_chain().model_dump(mode="json")
        path.write_text(json.dumps(graph, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Exported {len(graph['nodes'])} qualitative segments.")
    if args.write_economics:
        path = Path(__file__).resolve().parents[1] / "web/public/demo/economics.json"
        scenario = illustrative_scenario().model_dump(mode="json")
        assert scenario["provenance"]["observed"] is False
        path.write_text(json.dumps(scenario, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print("Exported a hypothetical economics example; no observed amounts.")
    if args.openapi:
        args.openapi.write_text(json.dumps(app.openapi(), indent=2) + "\n", encoding="utf-8")
        print(f"Exported {len(app.openapi()['paths'])} FastAPI paths.")


if __name__ == "__main__":
    main()
