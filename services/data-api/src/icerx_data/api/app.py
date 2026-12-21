"""FastAPI entry point for aggregate indicators (no airport-level endpoints)."""
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Path, Query, Request
from fastapi.responses import Response

from icerx_data.domain.coverage import CoverageReport, Sort, coverage_csv, normalize_country, select
from icerx_data.providers.noaa_climate import ClimateQuery, ClimateSeries, ClimateUnavailable, NOAAClimateProvider
from icerx_data.providers.ourairports import Repository, SourceFailure, default_repository

from icerx_data.domain.economics import EconomicsInputs, EconomicsScenario, calculate_economics
from icerx_data.domain.providers_status import ProviderCapabilities, provider_capabilities
from icerx_data.domain.value_chain import ValueChain, civilian_value_chain
from icerx_data.providers.world_bank import HistoricalSourceError, PassengerHistory, WBPassengerProvider
from icerx_data.snapshots.archive import ArchiveUnavailable, EditionComparison, EditionDetail, EditionIndex
from icerx_data.snapshots.diff import IncomparableEditions, coverage_diff

DISCLAIMER = "Coverage and data quality indicators from OurAirports. Not traffic, safety, or operational data."
CountryQuery = Annotated[list[str] | None, Query(max_length=50)]
LimitQuery = Annotated[int, Query(ge=1, le=300)]
_EDITION_PATTERN = r"^oa-[a-f0-9]{64}$"
EditionQuery = Annotated[str, Query(pattern=_EDITION_PATTERN)]
EditionPath = Annotated[str, Path(pattern=_EDITION_PATTERN)]


def create_app(repository: Repository | None = None, passengers: WBPassengerProvider | None = None,
               climate: NOAAClimateProvider | None = None):
    store = repository or default_repository()
    series = passengers or WBPassengerProvider()
    climate_context = climate or NOAAClimateProvider()
    app = FastAPI(title="Aviation Infrastructure Coverage", version="1.0.0", description=DISCLAIMER)

    def normalized_codes(countries):
        try:
            return [normalize_country(code) for code in countries]
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    def get_report(countries, sort, limit, offline):
        normalized = normalized_codes(countries)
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
                "csv": "/v1/countries.csv", "value_chain": "/v1/value-chain",
                "archive": "/v1/snapshots", "annual_passengers": "/v1/annual/passengers",
                "economics": "/v1/scenarios/economics", "providers": "/v1/providers",
                "historical_climate": "/v1/climate/monthly",
                "disclaimer": DISCLAIMER}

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

    @app.get("/v1/annual/passengers", response_model=PassengerHistory)
    def annual_passengers(country: Annotated[str, Query(pattern=r"^[a-zA-Z]{2}$")],
                          start_year: Annotated[int, Query(ge=1960, le=2100)] = 2010,
                          end_year: Annotated[int, Query(ge=1960, le=2100)] = 2024):
        """Separate annual WDI reporting-economy series; not airport throughput or live traffic."""
        try:
            return series.get(country, start_year, end_year)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except HistoricalSourceError as exc:
            raise HTTPException(503, "Historical World Bank series unavailable.",
                                headers={"Retry-After": "300"}) from exc

    @app.get("/v1/climate/monthly", response_model=ClimateSeries)
    def monthly_climate(request: Request, selection: Annotated[ClimateQuery, Query()]):
        """Bounded NOAA continental monthly history, never airport or operational weather."""
        names = [name for name, _ in request.query_params.multi_items()]
        if len(names) != len(set(names)):
            raise HTTPException(422, "Duplicate historical climate parameters are not accepted.")
        try:
            return climate_context.get(selection)
        except ClimateUnavailable as exc:
            raise HTTPException(503, "NOAA historical climate context unavailable.",
                                headers={"Retry-After": "300"}) from exc

    @app.get("/v1/providers", response_model=ProviderCapabilities)
    def providers():
        """Capabilities only; this route never makes upstream calls."""
        return provider_capabilities()

    @app.get("/v1/scenarios/economics", response_model=EconomicsScenario)
    def economics(request: Request, inputs: Annotated[EconomicsInputs, Query()]):
        """Hypothetical cost allocation and fuel sensitivity; no upstream data or write side effects."""
        names = [name for name, _ in request.query_params.multi_items()]
        if len(names) != len(set(names)):
            raise HTTPException(422, "Duplicate assumption parameters are not accepted.")
        return calculate_economics(inputs)

    @app.get("/v1/value-chain", response_model=ValueChain)
    def value_chain():
        """Cited curated commercial relationships, without quantitative weights or geographic routes."""
        return civilian_value_chain()

    @app.get("/v1/snapshots", response_model=EditionIndex)
    def editions(limit: Annotated[int, Query(ge=1, le=30)] = 15):
        """List unique live aggregate editions already archived by this installation."""
        if store.archive is None:
            return EditionIndex(enabled=False, limit=limit, editions=[])
        try:
            return EditionIndex(enabled=True, limit=limit, editions=store.archive.list(limit))
        except ArchiveUnavailable as exc:
            raise HTTPException(503, "Archive unavailable.") from exc

    def archived(*edition_ids):
        if store.archive is None:
            raise HTTPException(404, "Archive is not enabled.")
        try:
            editions = store.archive.get_many(*edition_ids)
        except ArchiveUnavailable as exc:
            raise HTTPException(503, "Archive unavailable or edition integrity check failed.") from exc
        if any(item is None for item in editions):
            raise HTTPException(404, "Edition not found.")
        return editions

    @app.get("/v1/snapshots/diff", response_model=EditionComparison)
    def edition_diff(request: Request, before: EditionQuery, after: EditionQuery,
                     country: CountryQuery = None,
                     domain: Literal["coverage", "value_chain", "economics"] = "coverage"):
        """Compare exact archived coverage editions; illustrative scenarios are not observations."""
        if any(len(request.query_params.getlist(field)) > 1 for field in ("before", "after", "domain")):
            raise HTTPException(422, "Duplicate archive edition or domain parameters are not accepted.")
        if domain != "coverage":
            raise HTTPException(422, "Only coverage has archived observations. "
                                     "Value-chain and economics scenarios are not historical data.")
        codes = normalized_codes(country or [])
        left, right = archived(before, after)
        try:
            return coverage_diff(left, right, codes)
        except IncomparableEditions as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get("/v1/snapshots/{snapshot_id}", response_model=EditionDetail)
    def edition_detail(snapshot_id: EditionPath, country: CountryQuery = None):
        """Retrieve a verified aggregate edition and explicitly identify unobserved countries."""
        codes = normalized_codes(country or [])
        (edition, snap), = archived(snapshot_id)
        rows, missing = select(snap.countries, codes, "scheduled", len(snap.countries))
        return EditionDetail(edition=edition, audit=snap.audit, missing_countries=missing, countries=rows)

    return app


app = create_app()
