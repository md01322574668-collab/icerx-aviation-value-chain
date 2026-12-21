"""FastAPI entry point for aggregate indicators (no airport-level endpoints)."""
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import Response

from airport_domain import CoverageReport, Sort, coverage_csv, normalize_country, select
from airport_provider import Repository, SourceFailure, default_repository

DISCLAIMER = "Coverage and data quality indicators from OurAirports. Not traffic, safety, or operational data."
CountryQuery = Annotated[list[str] | None, Query(max_length=50)]
LimitQuery = Annotated[int, Query(ge=1, le=300)]


def create_app(repository: Repository | None = None):
    store = repository or default_repository()
    app = FastAPI(title="Aviation Infrastructure Coverage", version="1.0.0", description=DISCLAIMER)

    def get_report(countries, sort, limit, offline):
        try:
            normalized = [normalize_country(code) for code in countries]
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        try:
            snapshot, mode = store.get(offline=offline)
        except SourceFailure as exc:
            raise HTTPException(503, str(exc), headers={"Retry-After": "300"}) from exc
        rows, missing = select(snapshot.countries, normalized, sort, limit)
        return CoverageReport(source=snapshot.provenance, audit=snapshot.audit, mode=mode,
                              countries=rows, missing_countries=missing)

    @app.get("/", include_in_schema=False)
    def index():
        return {"docs": "/docs", "country_coverage": "/v1/countries",
                "csv": "/v1/countries.csv", "disclaimer": DISCLAIMER}

    @app.get("/healthz")
    def health():
        """Process health, not upstream availability."""
        return {"status": "ok"}

    @app.get("/v1/countries", response_model=CoverageReport)
    def countries(country: CountryQuery = None, sort: Sort = "scheduled",
                  limit: LimitQuery = 25, offline: bool = False):
        return get_report(country or [], sort, limit, offline)

    @app.get("/v1/countries.csv", response_class=Response)
    def export_csv(country: CountryQuery = None, sort: Sort = "scheduled",
                     limit: LimitQuery = 25, offline: bool = False):
        report = get_report(country or [], sort, limit, offline)
        return Response(coverage_csv(report), media_type="text/csv",
                        headers={"X-Source-SHA256": report.source.sha256,
                                 "X-Source-Acquired-At": report.source.acquired_at.isoformat(),
                                 "X-Source-Mode": report.mode})

    return app


app = create_app()
