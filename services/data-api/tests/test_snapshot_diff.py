from datetime import datetime, timezone
import hashlib
import json
import sqlite3

from fastapi.testclient import TestClient
import pytest

from icerx_data.api.app import create_app
from icerx_data.providers.ourairports import Repository, snapshot_from
from icerx_data.snapshots.archive import ArchiveUnavailable, EditionArchive

_HEAD = b"ident,type,iso_country,scheduled_service,iata_code\n"
_A = _HEAD + b"a,large_airport,CA,no,\nb,small_airport,AU,no,AAA\nc,small_airport,AU,yes,BBB\n"
_B = _HEAD + b"a,large_airport,CA,yes,CCC\nd,small_airport,CA,no,\ne,small_airport,GB,no,DDD\n"


class _NoFetch:
    def fetch(self):
        raise AssertionError("Archive reads must never contact a network provider")


def _archive(tmp_path, dates=(1, 2), captures=True):
    path = tmp_path / "history" / "editions.sqlite3"
    archive = EditionArchive(path)
    ids = []
    for source, day in zip((_A, _B), dates, strict=True):
        snapshot = snapshot_from(source)
        snapshot.provenance.acquired_at = datetime(2024, 4, day, tzinfo=timezone.utc)
        if captures:
            archive.record_live(snapshot)
        ids.append("oa-" + snapshot.provenance.sha256)
    repository = Repository(_NoFetch(), tmp_path / "last.json", archive=archive)
    return create_app(repository), path, ids


def test_exact_pair_returns_absolute_and_relative_changes(tmp_path):
    app, path, (before, after) = _archive(tmp_path)
    original = path.read_bytes()
    with TestClient(app) as client:
        editions = client.get("/v1/snapshots?limit=2").json()["editions"]
        assert [item["snapshot_id"] for item in editions] == [after, before]
        response = client.get("/v1/snapshots/diff", params={
            "before": before, "after": after,
            "country": ["AU", "CA", "GB", "JP"],
            "domain": "coverage",
        })
    assert response.status_code == 200, response.text
    report = response.json()
    metrics = {row["key"]: row for row in report["diffs"]}
    assert report["before"]["snapshot_id"] == before
    assert report["after"]["snapshot_id"] == after
    assert report["domain"] == "coverage"
    assert metrics["CA.listed_sites"]["delta"] == 1
    assert metrics["CA.listed_sites"]["delta_pct"] == 100
    assert metrics["CA.scheduled_sites"]["delta"] == 1
    assert metrics["CA.scheduled_sites"]["direction"] == "up"
    assert metrics["CA.scheduled_sites"]["delta_pct"] is None
    assert metrics["CA.scheduled_sites"]["relative_status"] == "zero_baseline"
    assert metrics["CA.scheduled_share_pct"]["delta"] == 50
    assert metrics["CA.scheduled_share_pct"]["unit"] == "percentage_points"
    assert metrics["AU.listed_sites"]["before"] == 2 and metrics["AU.listed_sites"]["after"] is None
    assert metrics["GB.listed_sites"]["before"] is None and metrics["GB.listed_sites"]["after"] == 1
    assert metrics["JP.listed_sites"]["delta"] is None
    assert all(metrics[c + ".listed_sites"]["direction"] == "unavailable" for c in ("AU", "GB", "JP"))
    assert report["summary"] == {"compared_countries": 1, "changed_metrics": 4,
                                 "largest_mover": {"key": "CA.listed_sites", "delta_pct": 100.0}}
    assert path.read_bytes() == original


def test_empty_and_absent_are_not_fake_history_or_writes(tmp_path):
    app, path, (before, after) = _archive(tmp_path, captures=False)
    with TestClient(app) as client:
        response = client.get("/v1/snapshots?limit=30")
        assert response.status_code == 200 and response.json()["editions"] == []
        assert client.get("/v1/snapshots?limit=31").status_code == 422
        assert client.get("/v1/snapshots/diff", params={"before": before, "after": after}).status_code == 404
    assert not path.exists() and not path.parent.exists()


@pytest.mark.parametrize("field", ["payload", "source_sha256", "source_url", "countries"])
def test_both_listing_and_comparison_refuse_tampered_editions(tmp_path, field):
    app, path, (before, after) = _archive(tmp_path)
    with sqlite3.connect(path) as db:
        if field == "payload":
            db.execute("UPDATE editions_v1 SET payload = ? WHERE snapshot_id = ?", (b"{}", after))
        elif field == "source_sha256":
            db.execute("UPDATE editions_v1 SET source_sha256 = ? WHERE snapshot_id = ?", ("0" * 64, after))
        elif field == "source_url":
            db.execute("UPDATE editions_v1 SET source_url = ? WHERE snapshot_id = ?", ("https://example.com", after))
        else:
            db.execute("UPDATE editions_v1 SET countries = ? WHERE snapshot_id = ?", (500, after))
    with TestClient(app) as client:
        assert client.get("/v1/snapshots").status_code == 503
        assert client.get("/v1/snapshots/diff", params={"before": before, "after": after}).status_code == 503


def test_edition_metrics_are_validated_not_only_checksummed(tmp_path):
    app, path, (before, after) = _archive(tmp_path)
    with sqlite3.connect(path) as db:
        raw, = db.execute("SELECT payload FROM editions_v1 WHERE snapshot_id = ?", (after,)).fetchone()
        document = json.loads(raw)
        document["countries"][0]["scheduled_sites"] = -1
        payload = json.dumps(document).encode()
        db.execute("UPDATE editions_v1 SET payload=?, payload_sha256=? WHERE snapshot_id=?",
                   (payload, hashlib.sha256(payload).hexdigest(), after))
    with TestClient(app) as client:
        assert client.get("/v1/snapshots/diff", params={"before": before, "after": after}).status_code == 503


def test_incomparable_and_duplicate_pair_selections_return_422(tmp_path):
    app, _, (before, after) = _archive(tmp_path, dates=(1, 1))
    with TestClient(app) as client:
        path = "/v1/snapshots/diff"
        for params in [
            {"before": before, "after": before},
            {"before": before, "after": after},
            {"before": before, "after": after, "domain": "value_chain"},
            {"before": before, "after": after, "domain": "economics"},
            [("before", before), ("before", after), ("after", after)],
        ]:
            assert client.get(path, params=params).status_code == 422


def test_live_archive_rejects_other_source_before_creating_db(tmp_path):
    archive = EditionArchive(tmp_path / "history.sqlite3")
    untrusted = snapshot_from(_A, url="https://example.com/data.csv")
    with pytest.raises(ArchiveUnavailable):
        archive.record_live(untrusted)
    assert not archive.path.exists()
