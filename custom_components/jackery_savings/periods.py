"""Calendar totals and chart data for the dashboard."""

from datetime import datetime, time, timedelta, timezone

# UTC hour keys keep both occurrences of a repeated local hour distinct.
HOUR_FORMAT = "%Y-%m-%dT%H:00Z"
DAY_HISTORY_LIMIT = 31


def _hours_through(now: datetime) -> list[str]:
    """List elapsed UTC hours belonging to the local calendar day."""
    utc_hour = now.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return [
        hour.strftime(HOUR_FORMAT)
        for offset in range(24, -1, -1)
        if (hour := utc_hour - timedelta(hours=offset)).astimezone(now.tzinfo).date() == now.date()
    ]


def correct_legacy_solar_value(totals: dict[str, float], *, solar_configured: bool) -> None:
    """Bound legacy solar export using the stored value per kWh of net export."""
    generation = totals.get("solar_generation_kwh")
    if generation is None:
        return
    if generation == 0:
        if solar_configured and "battery_charge_cost" in totals:
            totals["battery_charge_cost"] -= totals.get("solar_to_battery_value", 0.0)
        for metric in ("solar_direct_kwh", "solar_export_value", "solar_to_battery_value", "solar_savings"):
            if metric in totals:
                totals[metric] = 0.0
        return

    net_export = totals.get("grid_export_kwh", 0.0)
    possible_solar_export = max(0.0, generation - totals.get("solar_direct_kwh", 0.0))
    if net_export <= possible_solar_export or "solar_export_value" not in totals:
        return
    old_value = totals["solar_export_value"]
    # The legacy store lacks priced solar-export volume and interval tariffs.
    corrected_value = old_value * (possible_solar_export / net_export)
    totals["solar_export_value"] = corrected_value
    if "solar_savings" in totals:
        totals["solar_savings"] += corrected_value - old_value


class PeriodTotals:
    """Keep compact summaries alongside the existing lifetime totals."""

    def __init__(self) -> None:
        self.started_at: str | None = None
        self.buckets: dict[str, dict[str, dict[str, float]]] = {
            "hour": {}, "day": {}, "month": {}, "year": {},
        }

    def restore(self, saved: dict) -> None:
        self.started_at = saved.get("started_at")
        for period in self.buckets:
            self.buckets[period] = saved.get(period, {})

    def correct_legacy_solar_values(self, *, solar_configured: bool) -> None:
        for buckets in self.buckets.values():
            for totals in buckets.values():
                correct_legacy_solar_value(totals, solar_configured=solar_configured)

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
        midnight = datetime.combine(today + timedelta(days=1), time.min, now.tzinfo)
        stored_days = sorted(self.buckets["day"])
        previous_days = [key for key in stored_days if key < day][-DAY_HISTORY_LIMIT:]
        last_hour_by_day = {}
        for stamp in sorted(self.buckets["hour"]):
            hour = datetime.fromisoformat(stamp).astimezone(now.tzinfo)
            last_hour_by_day[hour.date().isoformat()] = hour
        return {
            "started_at": self.started_at,
            "today": day,
            "remaining_seconds_today": max(0, round(midnight.timestamp() - now.timestamp())),
            "months": self.buckets["month"],
            "day_history": {
                key: {
                    "totals": self.buckets["day"][key],
                    "hours": self._series("hour", _hours_through(last_hour_by_day[key]))
                    if key in last_hour_by_day else [],
                }
                for key in previous_days
            },
            "days": [
                [*point, round(self.buckets["day"][point[0]].get("observed_seconds", 0))]
                for point in self._series("day", stored_days)
            ],
            "totals": {
                "day": self.buckets["day"].get(day, {}),
                "month": self.buckets["month"].get(month, {}),
                "year": self.buckets["year"].get(year, {}),
            },
            "series": {
                "day": self._series("hour", _hours_through(now)),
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
