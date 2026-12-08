"""Summaries of measured battery activity and the price at each sample."""

from datetime import datetime, timedelta


class BatteryActivity:
    """Keep recent fine-grained observations plus calendar SOC boundaries."""

    def __init__(self) -> None:
        self.samples: list[list] = []
        self.started_on: str | None = None
        self.recovered_spans: list[list[str]] = []
        self.soc: dict[str, dict[str, list]] = {
            "day": {}, "month": {}, "year": {}, "all": {},
        }

    def restore(self, saved: dict) -> None:
        self.samples = saved.get("samples", [])
        self.started_on = saved.get("started_on")
        self.recovered_spans = saved.get("recovered_spans", [])
        for period in self.soc:
            self.soc[period] = saved.get("soc", {}).get(period, {})

    def as_dict(self) -> dict:
        return {
            "samples": self.samples, "soc": self.soc, "started_on": self.started_on,
            "recovered_spans": self.recovered_spans,
        }

    def add(
        self, now: datetime, price: float | None, deltas: dict[str, float],
        soc: float | None, consecutive: bool, previous: datetime | None,
    ) -> None:
        """Store interval energy only when consecutive readings are usable."""
        stamp = now.isoformat()
        day = now.date().isoformat()
        if self.started_on is None:
            self.started_on = day
        # A cumulative meter may book several days of energy on reconnection.
        # Those days cannot be filled with a second, estimated saving.
        if (
            previous and not consecutive and previous.date() != now.date()
            and any(key in deltas for key in ("battery_charge", "battery_discharge", "pv_charge", "battery_export"))
        ):
            self.recovered_spans.append([previous.date().isoformat(), day])
        known = consecutive and all(
            key in deltas for key in ("battery_charge", "battery_discharge")
        )
        self.samples.append([
            stamp, round(price, 5) if price is not None else None,
            *[
                round(deltas[key], 5) if known and key in deltas else None
                for key in ("battery_charge", "pv_charge", "battery_discharge", "battery_export")
            ],
            soc,
        ])
        cutoff = (now - timedelta(hours=50)).timestamp()
        self.samples = [
            sample for sample in self.samples
            if datetime.fromisoformat(sample[0]).timestamp() >= cutoff
        ][-650:]

        if soc is None:
            return

        for period, key, limit in (
            ("day", day, 1116), ("month", day[:7], 36),
            ("year", day[:4], 3), ("all", "all", 1),
        ):
            values = self.soc[period]
            boundary = values.setdefault(key, [soc, stamp, soc, stamp])
            boundary[2:] = [soc, stamp]
            if len(values) > limit:
                del values[min(values)]
