"""Capability declarations, not live upstream health checks."""
from typing import Literal

from pydantic import BaseModel


class ProviderCapability(BaseModel):
    id: Literal["ourairports", "world_bank_wdi", "noaa_historical_climate", "weather"]
    state: Literal["configured", "unsupported"]
    scope: str
    endpoint: str | None
    reason: str


class ProviderCapabilities(BaseModel):
    providers: list[ProviderCapability]
    notice: str = "Capabilities describe support, not current upstream connectivity."


def provider_capabilities() -> ProviderCapabilities:
    return ProviderCapabilities(providers=[
        ProviderCapability(id="ourairports", state="configured", scope="national inventory aggregates",
                           endpoint="/v1/countries", reason="Public OurAirports inventory; not traffic or site detail."),
        ProviderCapability(id="world_bank_wdi", state="configured", scope="annual reporting-economy observations",
                           endpoint="/v1/annual/passengers", reason="Historical passenger carriage; not live operations."),
        ProviderCapability(id="noaa_historical_climate", state="configured",
                           scope="contiguous U.S. national monthly average temperature, 1991–2024",
                           endpoint="/v1/climate/monthly", reason="Historical NOAA/NCEI climate context only."),
        ProviderCapability(id="weather", state="unsupported", scope="no operational weather or disruption observations",
                           endpoint=None, reason="No live METAR or fabricated weather fallback. "
                           "Financial sensitivity scenarios use assumptions and do not establish weather impacts."),
    ])
