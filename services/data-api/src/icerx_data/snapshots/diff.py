"""Compute deltas for the one historically archived observed domain: coverage."""
from icerx_data.domain.coverage import Snapshot, compare, normalize_country
from icerx_data.snapshots.archive import DiffSummary, Edition, EditionComparison, LargestMover, MetricChange

_METRICS = ("listed_sites", "scheduled_sites", "iata_coded_sites", "scheduled_share_pct")


class IncomparableEditions(ValueError):
    """Two selections cannot form a historical comparison."""


def coverage_diff(before: tuple[Edition, Snapshot], after: tuple[Edition, Snapshot],
                  countries: list[str]) -> EditionComparison:
    left, old = before
    right, new = after
    if left.snapshot_id == right.snapshot_id:
        raise IncomparableEditions("Select two different archive editions.")
    if left.acquired_at >= right.acquired_at:
        raise IncomparableEditions("Before edition must be captured earlier than after edition.")
    old_by_code = {row.country: row for row in old.countries}
    new_by_code = {row.country: row for row in new.countries}
    codes = sorted({normalize_country(x) for x in countries}
                   or old_by_code.keys() | new_by_code.keys())
    diffs = []
    for code in codes:
        old_row, new_row = old_by_code.get(code), new_by_code.get(code)
        for metric in _METRICS:
            previous = getattr(old_row, metric) if old_row else None
            current = getattr(new_row, metric) if new_row else None
            if previous is None or current is None:
                delta, relative, direction, relative_status = None, None, "unavailable", "missing"
            else:
                delta = round(current - previous, 2)
                direction = "up" if delta > 0 else "down" if delta < 0 else "unchanged"
                relative_status = "available" if previous else "zero_baseline"
                relative = round(delta / abs(previous) * 100, 2) if previous else None
            diffs.append(MetricChange(
                key=f"{code}.{metric}", country=code, metric=metric,
                unit="percentage_points" if metric == "scheduled_share_pct" else "count",
                before=previous, after=current, delta=delta, delta_pct=relative,
                direction=direction, relative_status=relative_status,
            ))
    changed = [item for item in diffs if item.direction in {"up", "down"}]
    ranked = [(item, item.delta_pct) for item in changed if item.delta_pct is not None]
    largest = None
    if ranked:
        winner, value = min(ranked, key=lambda pair: (-abs(pair[1]), pair[0].key))
        largest = LargestMover(key=winner.key, delta_pct=value)
    return EditionComparison(
        before=left, after=right, changes=compare(old, new, countries), diffs=diffs,
        summary=DiffSummary(compared_countries=sum(c in old_by_code and c in new_by_code for c in codes),
                            changed_metrics=len(changed), largest_mover=largest),
    )
