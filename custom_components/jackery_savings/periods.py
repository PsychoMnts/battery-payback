"""Calendar totals and chart data for the dashboard."""

from datetime import datetime, timedelta, timezone

# UTC hour keys keep both occurrences of a repeated local hour distinct.
HOUR_FORMAT = "%Y-%m-%dT%H:00Z"


def correct_zero_generation(totals: dict[str, float], *, solar_configured: bool) -> None:
    """Remove legacy solar credits for totals with zero recorded generation."""
    if totals.get("solar_generation_kwh") != 0:
        return
    if solar_configured and "battery_charge_cost" in totals:
        totals["battery_charge_cost"] -= totals.get("solar_to_battery_value", 0.0)
    for metric in ("solar_direct_kwh", "solar_export_value", "solar_to_battery_value", "solar_savings"):
        if metric in totals:
            totals[metric] = 0.0


class PeriodTotals:
    """Keep compact summaries alongside the existing lifetime totals."""

    def __init__(self) -> None:
        self.started_at: str | None = None
        self.buckets: dict[str, dict[str, dict[str, float]]] = {
            "hour": {}, "day": {}, "month": {}, "year": {},
        }

    def restore(self, saved: dict, *, solar_configured: bool) -> None:
        self.started_at = saved.get("started_at")
        for period in self.buckets:
            self.buckets[period] = saved.get(period, {})
            for totals in self.buckets[period].values():
                correct_zero_generation(totals, solar_configured=solar_configured)

    def as_dict(self) -> dict:
        return {"started_at": self.started_at, **self.buckets}

    def add(self, now: datetime, increments: dict[str, float]) -> None:
        if self.started_at is None:
            self.started_at = now.isoformat()
        hour = now.astimezone(timezone.utc).strftime(HOUR_FORMAT)
        day = now.date().isoformat()
        month, year = day[:7], day[:4]
        for period, key in (("hour", hour), ("day", day), ("month", month), ("year", year)):
            totals = self.buckets[period].setdefault(key, {})
            for metric, value in increments.items():
                totals[metric] = totals.get(metric, 0.0) + value

        self._retain("hour", 72)
        self._retain("day", 1116)
        self._retain("month", 36)
        self._retain("year", 3)

    def _retain(self, period: str, limit: int) -> None:
        buckets = self.buckets[period]
        if len(buckets) > limit:
            for key in sorted(buckets)[:-limit]:
                del buckets[key]

    def dashboard(self, now: datetime) -> dict:
        """Return totals for the active periods and compact graph series."""
        today = now.date()
        day = today.isoformat()
        month, year = day[:7], day[:4]
        # Iterate over elapsed hours in UTC, then check their local dates.
        utc_hour = now.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
        hours_today = [
            hour.strftime(HOUR_FORMAT)
            for offset in range(24, -1, -1)
            if (hour := utc_hour - timedelta(hours=offset)).astimezone(now.tzinfo).date() == today
        ]
        return {
            "started_at": self.started_at,
            "today": day,
            "months": self.buckets["month"],
            "days": [
                [*point, round(self.buckets["day"][point[0]].get("observed_seconds", 0))]
                for point in self._series("day", sorted(self.buckets["day"]))
            ],
            "totals": {
                "day": self.buckets["day"].get(day, {}),
                "month": self.buckets["month"].get(month, {}),
                "year": self.buckets["year"].get(year, {}),
            },
            "series": {
                "day": self._series("hour", hours_today),
                "month": self._series("day", [
                    today.replace(day=number).isoformat()
                    for number in range(1, today.day + 1)
                ]),
                "year": self._series("month", [
                    f"{year}-{number:02d}" for number in range(1, now.month + 1)
                ]),
                "all": self._series("month", sorted(self.buckets["month"])[-24:]),
            },
        }

    def _series(self, period: str, keys: list[str]) -> list[list]:
        points = []
        for key in keys:
            values = self.buckets[period].get(key)
            if values is None:
                points.append([key, None, None])
                continue
            battery = values.get("battery_discharge_value", 0) - values.get("battery_charge_cost", 0)
            points.append([key, round(battery, 4), round(values.get("solar_savings", 0), 4)])
        return points
