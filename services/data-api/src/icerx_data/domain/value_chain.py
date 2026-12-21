"""A cited taxonomy of commercial relationships, not a measured flow graph."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, HttpUrl

SegmentId = Literal["manufacturing", "finance", "carriers", "infrastructure",
                    "maintenance", "distribution", "demand"]


class TaxonomySource(BaseModel):
    id: str
    title: str
    url: HttpUrl


class Segment(BaseModel):
    id: SegmentId
    label: str
    description: str
    examples: list[str]
    metric_labels: list[str]
    source_ids: list[str]


class Relationship(BaseModel):
    source: SegmentId
    target: SegmentId
    relationship: str
    description: str
    source_ids: list[str]


class ValueChain(BaseModel):
    schema_version: Literal["1"] = "1"
    as_of: date
    methodology: str
    notice: str
    sources: list[TaxonomySource]
    nodes: list[Segment]
    edges: list[Relationship]


_SOURCES = [
    TaxonomySource(id="iata-value-chain", title="IATA Aviation Value Chain analysis",
                   url="https://www.iata.org/en/iata-repository/publications/economic-reports/aviation-value-chain"),
    TaxonomySource(id="icao-asa", title="ICAO Aviation Satellite Account methodological framework",
                   url="https://www.icao.int/sustainability/aviation-satellite-account"),
]


def civilian_value_chain() -> ValueChain:
    rows = [
        ("manufacturing", "Manufacturing & supply", "Aircraft, engines and components enter the civilian market.",
         ["Airframe OEM", "Engine OEM", "Avionics supplier"], ["Deliveries", "Backlog"]),
        ("finance", "Assets & finance", "Leasing, lending and insurance enable aircraft asset access.",
         ["Operating lessor", "Lender", "Insurer"], ["Lease expense", "Financing costs"]),
        ("carriers", "Air carriers", "Passenger and freight carriers provide transport services.",
         ["Full-service airline", "Low-cost airline", "Cargo carrier"], ["Revenue passenger-km", "Load factor"]),
        ("infrastructure", "Infrastructure & services", "Airports and service providers enable commercial activity.",
         ["Airport operator", "Ground services", "Fuel supplier"], ["Non-aeronautical revenue", "Fuel expense"]),
        ("maintenance", "Lifecycle support", "MRO and parts distribution support an aircraft's commercial lifecycle.",
         ["MRO provider", "Parts distributor"], ["Maintenance expense", "Aftermarket revenue"]),
        ("distribution", "Distribution & channels", "Intermediaries sell transport access and organize freight services.",
         ["Travel retailer", "Distribution system", "Freight forwarder"], ["Distribution cost", "Booking revenue"]),
        ("demand", "End demand", "Households and businesses purchase travel or shipment services.",
         ["Leisure travel", "Corporate travel", "Shippers"], ["Passengers carried", "Freight tonne-km"]),
    ]
    edges = [
        ("manufacturing", "finance", "asset supply", "Manufacturers sell aircraft that may become financing or leasing assets."),
        ("manufacturing", "carriers", "asset supply", "Carriers also source aircraft directly from manufacturers."),
        ("manufacturing", "maintenance", "component supply", "Equipment and replacement parts enter the lifecycle support market."),
        ("finance", "carriers", "asset access", "Financiers and lessors provide commercial access to aircraft assets."),
        ("infrastructure", "carriers", "service inputs", "Airport, ground and fuel suppliers provide business inputs to carriers."),
        ("maintenance", "carriers", "lifecycle services", "MRO and parts suppliers support fleets across their service lives."),
        ("carriers", "distribution", "inventory marketed", "Intermediaries market carrier capacity to travel and shipping buyers."),
        ("carriers", "demand", "direct sales", "Carriers may sell directly to passengers and shippers."),
        ("distribution", "demand", "intermediated sales", "Retail and freight channels connect services with final buyers."),
    ]
    return ValueChain(
        as_of=date(2026, 12, 21), sources=_SOURCES,
        methodology="Original qualitative grouping informed by IATA subsectors and ICAO economic accounting.",
        notice="Relationships and metric names are illustrative descriptions, not observed allocations, geographic routes, weights, or forecasts.",
        nodes=[Segment(id=i, label=l, description=d, examples=e, metric_labels=m,
                       source_ids=["iata-value-chain", "icao-asa"])
               for i, l, d, e, m in rows],
        edges=[Relationship(source=s, target=t, relationship=r, description=d,
                            source_ids=["iata-value-chain", "icao-asa"])
               for s, t, r, d in edges],
    )
