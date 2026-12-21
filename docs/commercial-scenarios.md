# Offline aviation scenarios

This command calculates a historical or hypothetical **aggregate** scenario using your inputs. It does not fetch live data, predict demand or prices, calculate regulatory compliance, or read model output. Use one reporting period and one currency; retain your own input sources separately.

## Commercial unit economics

Save as `commercial.json` and run `python research_cases/aviation_scenario.py commercial commercial.json`:

```json
{"departures": 100, "seats_per_departure": 150, "load_factor_percent": 80, "net_fare_per_passenger": 120, "ancillary_per_passenger": 15, "variable_cost_per_departure": 12000, "period_fixed_cost": 150000}
```

- Available seats = departures × seats per departure. Expected passengers = available seats × load factor ÷ 100.
- Revenue = expected passengers × (net fare + ancillary revenue per passenger).
- Cost = departures × variable cost per departure + period fixed cost. Operating contribution = revenue − cost; it is not audited profit.
- Break-even load factor = cost ÷ (available seats × revenue per passenger) × 100. Above 100% means break-even is not possible on these inputs; it is null if revenue per passenger is zero.

The hypothetical example yields 12,000 expected passengers, 270,000 operating contribution and a 66.666667% break-even load factor. Enter fixed costs only once and do not include the same costs in the departure figure.

## Aggregate SAF lifecycle scenario

Save as `saf.json` and run `python research_cases/aviation_scenario.py saf saf.json`:

```json
{"total_fuel_energy_mj": 1000000, "saf_energy_share_percent": 20, "conventional_lifecycle_gco2e_per_mj": 100, "saf_lifecycle_gco2e_per_mj": 50}
```

Use a consistent lifecycle accounting boundary and energy-based blend share, not volume share. The intensities above are hypothetical, not industry defaults.

- Baseline tonnes CO₂e = total energy (MJ) × conventional intensity (g CO₂e/MJ) ÷ 1,000,000.
- Blend intensity = (1 − SAF share) × conventional intensity + SAF share × SAF intensity, where share is a fraction.
- Scenario tonnes CO₂e = total energy × blend intensity ÷ 1,000,000.
- Avoided emissions = baseline − scenario (negative if the scenario increases emissions). Avoided percent is null when the baseline is zero.

The example gives 100 baseline tonnes, 90 scenario tonnes, and 10 tonnes avoided (10%). The tool does not certify feedstocks or eligibility, or account separately for non-CO₂ effects.

Input must be a JSON object no larger than 16 KiB. Values must be finite nonnegative numbers no larger than 10¹⁵, with at most nine decimal places; percentages may not exceed 100. Departure and seat counts must be positive whole numbers. Output numeric fields are decimal strings rounded to six places.
