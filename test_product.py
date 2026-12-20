from datetime import timedelta
import json

import pytest
from fastapi.testclient import TestClient

from airport_api import create_app
from airport_domain import compare, select
from airport_provider import Repository, SourceFailure, snapshot_from
from aviation_value_chain import main

CSV = b"""ident,type,iso_country,scheduled_service,iata_code
a,large_airport,CA,yes,AAA
dup,airport,CA,yes,ABC
b,heliport,CA,,1X
C,closed_airport,CA,yes,CCC
a,large_airport,CA,yes,AAA
d,medium_airport,AU,no,DDD
"""


class Source:
    def __init__(self, fail=False):
        self.fail = fail
        self.calls = 0

    def fetch(self):
        self.calls += 1
        if self.fail:
            raise OSError("fixture outage")
        return snapshot_from(CSV)


@pytest.fixture
def store(tmp_path):
    return Repository(Source(), tmp_path / "cache.json")


def test_audit_excludes_closed_duplicate_unknown():
    snap = snapshot_from(CSV)
    assert snap.audit.total_rows == 6
    assert snap.audit.included == 3
    assert (snap.audit.closed, snap.audit.duplicate_identifier, snap.audit.unknown_type) == (1, 1, 1)
    ca = snap.countries[1]
    assert (ca.scheduled_share_pct, ca.scheduled_status_missing, ca.invalid_iata_codes) == (50, 1, 1)
    assert select(snap.countries, ["ca", "JP"], "listed", 300)[1] == ["JP"]


def test_diff_distinguishes_absence_from_zero():
    old = snapshot_from(CSV)
    new = snapshot_from(CSV.replace(b"d,medium_airport,AU,no,DDD\n", b""))
    rows = compare(old, new, ["AU", "CA", "NZ"])
    assert rows[0]["status"] == "missing_after" and rows[0]["listed_delta"] is None
    assert rows[1]["status"] == "comparable" and rows[1]["listed_delta"] == 0
    assert rows[2]["status"] == "missing_both"


def test_cache_live_hot_stale_and_offline(store):
    assert store.get()[1] == "live"
    assert store.get()[1] == "cache"
    store.source.fail = True
    assert store.get(refresh=True)[1] == "stale_cache"
    assert store.get(offline=True)[1] == "offline_cache"
    assert store.source.calls == 2


def test_old_cache_not_silently_served_and_corrupt_cache_not_reused(store):
    store.get()
    store.ttl = timedelta(0)
    store.max_stale = timedelta(0)
    store.source.fail = True
    with pytest.raises(SourceFailure):
        store.get(refresh=True)
    store.cache.write_text("not json")
    with pytest.raises(SourceFailure):
        store.get(offline=True)


def test_api_comparison_contract_and_csv_provenance(store):
    with TestClient(create_app(store)) as client:
        r = client.get("/v1/countries?country=CA&country=NZ")
        assert r.status_code == 200
        result = r.json()
        assert result["missing_countries"] == ["NZ"] and result["countries"][0]["country"] == "CA"
        export = client.get("/v1/countries.csv?country=CA")
        assert export.headers["X-Source-SHA256"] == result["source"]["sha256"]
        assert export.text.splitlines()[1].startswith("CA,2,1,50.0,1,1,1")
        assert client.get("/v1/countries?country=ABC").status_code == 422
        assert client.get("/v1/countries?limit=301").status_code == 422
        assert client.get("/openapi.json").status_code == 200


def test_api_cold_offline_is_503(store):
    with TestClient(create_app(store)) as client:
        r = client.get("/v1/countries?offline=true")
    assert r.status_code == 503 and r.headers["retry-after"] == "300"


def test_cli_uses_snapshot_and_compare(tmp_path, capsys):
    f = tmp_path / "sample.csv"
    f.write_bytes(CSV)
    main(["--snapshot", str(f), "--compare-to", str(f), "--country", "CA", "--json"])
    result = json.loads(capsys.readouterr().out)
    assert result["after_mode"] == "local_snapshot" and result["changes"][0]["listed_delta"] == 0
    assert tmp_path.name not in str(result)
