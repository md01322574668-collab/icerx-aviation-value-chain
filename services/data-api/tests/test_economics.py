from decimal import Decimal

from fastapi.testclient import TestClient

from icerx_data.api.app import create_app
from icerx_data.domain.economics import EconomicsInputs, calculate_economics, illustrative_scenario

_PATH = "/v1/scenarios/economics"
_CUSTOM = {
    "fuel_bp": 6000, "aircraft_finance_bp": 1000, "infrastructure_bp": 1000,
    "maintenance_bp": 500, "distribution_bp": 500, "carrier_ops_bp": 1000,
}


def _minor(value: float) -> int:
    return int(Decimal(str(value)) * 100)


def test_default_simulation_is_explicitly_unobserved_and_balanced():
    model = illustrative_scenario()
    assert model.provenance.source_mode == "illustrative_example"
    assert model.provenance.observed is False
    assert len(model.nodes) == 8 and len(model.links) == len(model.allocation) == 7
    assert sum(item.share_bp for item in model.allocation) == 10_000
    assert sum(_minor(link.value) for link in model.links) == _minor(model.unit_revenue)
    assert model.sensitivity.additional_cost == 48
    assert model.sensitivity.baseline_margin == 110
    assert model.sensitivity.stressed_margin == 62


def test_hypothetical_operator_assumptions_allow_negative_residual():
    model = calculate_economics(EconomicsInputs(**_CUSTOM, currency="EUR", fuel_shock_bp=2000))
    assert model.provenance.source_mode == "operator_assumptions"
    assert model.currency == "EUR"
    assert model.sensitivity.baseline_margin == 0
    assert model.sensitivity.additional_cost == 120
    assert model.sensitivity.stressed_margin == -120
    assert model.allocation[-1].stressed_value == -120
    assert all(link.value >= 0 for link in model.links)
    assert sum(_minor(row.stressed_value) for row in model.allocation) == _minor(model.unit_revenue)


def test_cent_apportionment_and_extreme_decrease_do_not_lose_revenue():
    model = calculate_economics(EconomicsInputs(unit_revenue=Decimal("0.17"), fuel_shock_bp=-10_000))
    assert sum(_minor(row.baseline_value) for row in model.allocation) == 17
    assert sum(_minor(row.stressed_value) for row in model.allocation) == 17
    assert model.allocation[0].stressed_value == 0


def test_economics_endpoint_openapi_and_availability():
    with TestClient(create_app()) as client:
        default = client.get(_PATH)
        assert default.status_code == 200
        assert default.json() == illustrative_scenario().model_dump(mode="json")
        result = client.get(_PATH, params={"currency": "CNY", **_CUSTOM, "fuel_shock_bp": -1000})
        assert result.status_code == 200
        assert result.json()["sensitivity"]["stressed_margin"] == 60
        provider_status = client.get("/v1/providers").json()
        weather = next(provider for provider in provider_status["providers"] if provider["id"] == "weather")
        assert weather["state"] == "unsupported" and weather["endpoint"] is None
        paths = client.get("/openapi.json").json()["paths"]
        assert _PATH in paths and "/v1/value-chain" in paths
        assert not any("/weather" in route for route in paths)


def test_endpoint_rejects_partial_invalid_duplicate_and_route_assumptions():
    impossible = {**_CUSTOM, "fuel_bp": 8000}
    invalid = [
        {"fuel_bp": 1000},
        impossible,
        {"unit_revenue": "10.001"},
        {"unit_revenue": "NaN"},
        {"fuel_shock_bp": 20_001},
        {"fuel_shock_bp": -10_001},
        {"currency": "eur"},
        {"currency": "XYZ"},
        {"airport": "AAA"},
        [("fuel_shock_bp", "0"), ("fuel_shock_bp", "2")],
    ]
    with TestClient(create_app()) as client:
        for params in invalid:
            assert client.get(_PATH, params=params).status_code == 422, params
        changed = client.get(_PATH, params={"fuel_shock_bp": 500})
        assert changed.status_code == 200
        assert changed.json()["provenance"]["source_mode"] == "illustrative_example"
