"""Deterministic country-agnostic financial illustrations, not airline operating models."""
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Currency = Literal["USD", "EUR", "CNY"]
CostId = Literal["fuel", "aircraft_finance", "infrastructure", "maintenance",
                 "distribution", "carrier_ops", "residual_margin"]
RevenueId = Literal["unit_revenue"]
_BP = 10_000
_CATEGORIES = (
    ("fuel", "Fuel expense", "航油费用"),
    ("aircraft_finance", "Aircraft & financing", "飞机与融资"),
    ("infrastructure", "Infrastructure services", "基础设施服务"),
    ("maintenance", "Lifecycle support", "全生命周期维护"),
    ("distribution", "Distribution", "分销费用"),
    ("carrier_ops", "Other carrier costs", "其他承运成本"),
    ("residual_margin", "Unallocated residual", "未分配余额"),
)
# Deliberately invented and distinct from any reported value-chain allocations.
_EXAMPLE = (2400, 1250, 1050, 900, 600, 2700)


class EconomicsInputs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    currency: Currency = "USD"
    unit_revenue: Decimal = Field(default=Decimal("1000.00"), ge=Decimal("0.01"),
                                  le=Decimal("1000000.00"), decimal_places=2)
    fuel_shock_bp: int = Field(default=2000, ge=-10_000, le=20_000)
    fuel_bp: int | None = Field(default=None, ge=0, le=_BP)
    aircraft_finance_bp: int | None = Field(default=None, ge=0, le=_BP)
    infrastructure_bp: int | None = Field(default=None, ge=0, le=_BP)
    maintenance_bp: int | None = Field(default=None, ge=0, le=_BP)
    distribution_bp: int | None = Field(default=None, ge=0, le=_BP)
    carrier_ops_bp: int | None = Field(default=None, ge=0, le=_BP)

    def cost_shares(self) -> tuple[int, ...] | None:
        fields = (self.fuel_bp, self.aircraft_finance_bp, self.infrastructure_bp,
                  self.maintenance_bp, self.distribution_bp, self.carrier_ops_bp)
        supplied = tuple(item for item in fields if item is not None)
        return supplied or None

    @model_validator(mode="after")
    def complete_allocation(self):
        supplied = self.cost_shares()
        if supplied is not None and (len(supplied) != 6 or sum(supplied) > _BP):
            raise ValueError("Supply all six cost shares together; their total must be no more than 10000 bp.")
        return self


class ScenarioProvenance(BaseModel):
    source_mode: Literal["illustrative_example", "operator_assumptions"]
    observed: Literal[False] = False
    methodology: str
    limitations: list[str]


class ScenarioNode(BaseModel):
    id: CostId | RevenueId
    label_en: str
    label_zh: str


class ScenarioLink(BaseModel):
    source: RevenueId = "unit_revenue"
    target: CostId
    value: float = Field(ge=0)


class AllocationItem(BaseModel):
    id: CostId
    label_en: str
    label_zh: str
    share_bp: int = Field(ge=0, le=_BP)
    baseline_value: float = Field(ge=0)
    stressed_value: float


class Sensitivity(BaseModel):
    fuel_shock_bp: int
    additional_cost: float
    baseline_margin: float
    stressed_margin: float


class EconomicsScenario(BaseModel):
    schema_version: Literal["1"] = "1"
    scenario: Literal["aggregate_cost_sensitivity"] = "aggregate_cost_sensitivity"
    currency: Currency
    unit_revenue: float
    provenance: ScenarioProvenance
    nodes: list[ScenarioNode]
    links: list[ScenarioLink]
    allocation: list[AllocationItem]
    sensitivity: Sensitivity


def _apportion(cents: int, shares: tuple[int, ...]) -> list[int]:
    """Largest-remainder apportionment balances exactly in cents, with stable ties."""
    splits = [divmod(cents * share, _BP) for share in shares]
    values = [whole for whole, _ in splits]
    residual = cents - sum(values)
    priority = sorted(range(len(splits)), key=lambda i: (-splits[i][1], i))
    for i in priority[:residual]:
        values[i] += 1
    return values


def _shock_minor(cents: int, shock_bp: int) -> int:
    absolute = (abs(cents * shock_bp) + _BP // 2) // _BP
    return -absolute if shock_bp < 0 else absolute


def calculate_economics(inputs: EconomicsInputs) -> EconomicsScenario:
    supplied = inputs.cost_shares()
    shares = supplied if supplied is not None else _EXAMPLE
    all_shares = (*shares, _BP - sum(shares))
    cents = int(inputs.unit_revenue * 100)
    baseline = _apportion(cents, all_shares)
    delta = _shock_minor(baseline[0], inputs.fuel_shock_bp)
    stressed = baseline.copy()
    stressed[0] += delta
    stressed[-1] -= delta

    allocation = [
        AllocationItem(id=i, label_en=en, label_zh=zh, share_bp=share,
                       baseline_value=old / 100, stressed_value=new / 100)
        for (i, en, zh), share, old, new in zip(_CATEGORIES, all_shares, baseline, stressed, strict=True)
    ]
    source = "operator_assumptions" if supplied is not None else "illustrative_example"
    return EconomicsScenario(
        currency=inputs.currency, unit_revenue=cents / 100,
        provenance=ScenarioProvenance(
            source_mode=source,
            methodology="Allocate a hypothetical revenue unit by basis-point shares. "
                        "Apportion baseline values to cents by largest remainder, then apply a "
                        "rounded relative fuel-cost shock. Revenue and other costs are held fixed.",
            limitations=[
                "These are unverified assumptions, not IATA data or observed airline financials.",
                "Unallocated residual is not reported profit or a carrier margin estimate.",
                "No demand, tax, exchange rate, hedging, pass-through, geography, or operations are modeled.",
                "Graph links show baseline allocation only; the scenario residual may be negative.",
            ],
        ),
        nodes=[ScenarioNode(id="unit_revenue", label_en="Hypothetical revenue", label_zh="假设收入"),
               *[ScenarioNode(id=i, label_en=en, label_zh=zh) for i, en, zh in _CATEGORIES]],
        links=[ScenarioLink(target=item.id, value=item.baseline_value) for item in allocation],
        allocation=allocation,
        sensitivity=Sensitivity(fuel_shock_bp=inputs.fuel_shock_bp, additional_cost=delta / 100,
                                baseline_margin=baseline[-1] / 100, stressed_margin=stressed[-1] / 100),
    )


def illustrative_scenario() -> EconomicsScenario:
    """Stable no-key example suitable for a static demo, not a factual source."""
    return calculate_economics(EconomicsInputs())
