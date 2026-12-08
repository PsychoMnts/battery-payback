"""Tariffs entered for an individual electricity contract."""

from datetime import datetime
from math import isfinite

CUSTOM_SUPPLIER = "custom"
CONF_CUSTOM_CONTRACT = "custom_contract"


def annual_export_brackets(text: str) -> list[tuple[float, float]]:
    """Parse one inclusive upper limit and annual cost per line."""
    brackets = []
    for line in text.splitlines():
        if not line.strip():
            continue
        limit, cost = line.replace(",", ".").split()
        upper = float("inf") if limit == "*" else float(limit)
        amount = float(cost)
        if (limit != "*" and not isfinite(upper)) or not isfinite(amount) or amount < 0:
            raise ValueError("Invalid export bracket")
        if upper < 0 or (brackets and upper <= brackets[-1][0]):
            raise ValueError("Export limits must increase")
        brackets.append((upper, amount))
    if brackets and isfinite(brackets[-1][0]):
        raise ValueError("The final export bracket needs an open upper limit")
    return brackets


def annual_export_cost(brackets: list[tuple[float, float]], kwh: float) -> float | None:
    """Find the annual cost at the given export volume."""
    return next((cost for upper, cost in brackets if kwh <= upper), None)


def custom_import_rate(contract: dict, now: datetime) -> float:
    """Select the fixed rate using the Home Assistant local time."""
    if contract["import_mode"] == "single":
        return contract["single_rate"]
    minute = now.hour * 60 + now.minute
    start, end = (
        int(clock[:2]) * 60 + int(clock[3:5])
        for clock in (contract["off_peak_start"], contract["off_peak_end"])
    )
    off_peak = start <= minute < end if start < end else minute >= start or minute < end
    if contract["off_peak_weekends"] and now.weekday() >= 5:
        off_peak = True
    return contract["off_peak_rate"] if off_peak else contract["peak_rate"]
