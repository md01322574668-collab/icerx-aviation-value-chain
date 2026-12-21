"""Calculate explicitly operator-supplied aggregate aviation scenarios."""
import argparse
from decimal import Decimal, localcontext
import json
from pathlib import Path


FIELDS = {
    "commercial": (
        "departures", "seats_per_departure", "load_factor_percent",
        "net_fare_per_passenger", "ancillary_per_passenger",
        "variable_cost_per_departure", "period_fixed_cost",
    ),
    "saf": (
        "total_fuel_energy_mj", "saf_energy_share_percent",
        "conventional_lifecycle_gco2e_per_mj", "saf_lifecycle_gco2e_per_mj",
    ),
}
MAX_INPUT = Decimal("1e15")


def calculate(kind, inputs):
    fields = FIELDS[kind]
    if not isinstance(inputs, dict) or inputs.keys() != set(fields):
        raise ValueError("Expected exactly these fields: " + ", ".join(fields))
    values = {}
    for name in fields:
        value = inputs[name]
        if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
            raise ValueError(f"{name} must be a JSON number")
        n = Decimal(value)
        if not n.is_finite() or not 0 <= n <= MAX_INPUT:
            raise ValueError(f"{name} must be finite and between 0 and {MAX_INPUT}")
        if n.is_zero():
            n = Decimal(0)
        elif n.as_tuple().exponent < -9:
            raise ValueError(f"{name} supports up to nine decimal places")
        if name.endswith("_percent") and n > 100:
            raise ValueError(f"{name} must not exceed 100")
        if name in ("departures", "seats_per_departure") and (n <= 0 or n != n.to_integral_value()):
            raise ValueError(f"{name} must be a positive whole number")
        values[name] = n

    with localcontext() as ctx:
        ctx.prec = 100
        if kind == "commercial":
            seats = values["departures"] * values["seats_per_departure"]
            carried = seats * values["load_factor_percent"] / 100
            yield_per_passenger = values["net_fare_per_passenger"] + values["ancillary_per_passenger"]
            revenue = carried * yield_per_passenger
            cost = values["departures"] * values["variable_cost_per_departure"] + values["period_fixed_cost"]
            outputs = {
                "available_seats": seats, "expected_passengers": carried,
                "total_revenue": revenue, "total_cost": cost,
                "operating_contribution": revenue - cost,
                "break_even_load_factor_percent": cost * 100 / (seats * yield_per_passenger) if yield_per_passenger else None,
            }
        else:
            energy = values["total_fuel_energy_mj"]
            blend = values["saf_energy_share_percent"] / 100
            conventional = values["conventional_lifecycle_gco2e_per_mj"]
            saf = values["saf_lifecycle_gco2e_per_mj"]
            baseline = energy * conventional / 1_000_000
            scenario = energy * ((1 - blend) * conventional + blend * saf) / 1_000_000
            outputs = {
                "baseline_lifecycle_tco2e": baseline, "scenario_lifecycle_tco2e": scenario,
                "avoided_lifecycle_tco2e": baseline - scenario,
                "avoided_lifecycle_percent": (baseline - scenario) * 100 / baseline if baseline else None,
            }
        rendered = {key: None if value is None else format(value, ".6f") for key, value in outputs.items()}
    return {"scenario": kind, "basis": "operator-supplied historical or hypothetical inputs",
            "source": "No external data or default coefficients", "outputs": rendered}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", choices=FIELDS)
    parser.add_argument("inputs", type=Path, help="JSON object containing operator-supplied inputs")
    args = parser.parse_args()
    try:
        with args.inputs.open("rb") as stream:
            raw = stream.read(16_385)
        if len(raw) > 16_384:
            raise ValueError("Input exceeds 16 KiB")
        def unique_object(pairs):
            obj = dict(pairs)
            if len(obj) != len(pairs):
                raise ValueError("Duplicate field")
            return obj
        inputs = json.loads(raw, parse_float=Decimal, parse_constant=Decimal, object_pairs_hook=unique_object)
        result = calculate(args.scenario, inputs)
    except (OSError, ValueError, RecursionError, ArithmeticError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
