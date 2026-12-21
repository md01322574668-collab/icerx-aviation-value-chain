from pathlib import Path
import json

from icerx_data.domain.coverage import CoverageReport
from icerx_data.domain.economics import illustrative_scenario
from icerx_data.domain.value_chain import civilian_value_chain

_DEMO = Path(__file__).resolve().parents[3] / 'web/public/demo'


def _load(name):
    return json.loads((_DEMO / name).read_text(encoding='utf-8'))


def test_demo_uses_canonical_graph_and_labels_hypothetical_values():
    assert _load('value-chain.json') == civilian_value_chain().model_dump(mode='json')
    scene = _load('economics.json')
    assert scene == illustrative_scenario().model_dump(mode='json')
    assert scene['provenance']['observed'] is False
    assert scene['provenance']['source_mode'] == 'illustrative_example'
    assert all('snapshot_id' not in row for row in scene['links'])


def test_frozen_asset_is_strict_national_coverage():
    payload = _load('coverage.json')
    report = CoverageReport.model_validate(payload)
    assert report.mode == 'offline_cache'
    assert report.source.url == 'https://davidmegginson.github.io/ourairports-data/airports.csv'
    codes = {row.country for row in report.countries}
    assert len(report.countries) == len(codes) == 16
    assert {'CA', 'AU'} <= codes
    assert all(
        set(row).isdisjoint({'airport', 'ident', 'latitude', 'longitude', 'station', 'address'})
        for row in payload['countries']
    )
