"""Estimate round-trip efficiency from rested low-SOC battery cycles."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from math import isfinite
from statistics import median

WINDOW_DAYS = 30
REQUIRED_DAYS = 3
REQUIRED_CYCLES = 3
LOW_TOLERANCE = 2.0
MIN_RISE = 10.0
MIN_CYCLE_KWH = 0.25
MIN_STOP_DISCHARGE_KWH = 0.10
REST_KWH = 0.005
REST_SECONDS = 15 * 60
MAX_INTERVAL_SECONDS = 450


@dataclass
class Rest:
    since: float
    low: float
    high: float
    energy: float = 0.0


@dataclass
class Cycle:
    start: float
    low: float
    peak: float
    charged: float = 0.0
    discharged: float = 0.0


class BatteryEfficiency:
    """Keep completed observations on disk and track the open cycle in memory."""

    def __init__(self) -> None:
        self.sources: list[str | None] = []
        self.day_lows: dict[str, float] = {}
        self.low: float | None = None
        self.cycles: list[dict] = []
        self._previous: tuple[float, tuple[float, ...]] | None = None
        self._rest: Rest | None = None
        self._cycle: Cycle | None = None
        self._matching_days = 0
        self._since_stop = 0.0

    def restore(self, saved: dict) -> None:
        self.sources = saved.get("sources", [])
        self.day_lows = saved.get("day_lows", {})
        self.low = saved.get("low")
        self.cycles = saved.get("cycles", [])

    def as_dict(self) -> dict:
        return {
            "sources": self.sources, "day_lows": self.day_lows,
            "low": self.low, "cycles": self.cycles,
        }

    def configure(self, sources: list[str | None]) -> bool:
        """Start a fresh history whenever the battery or its meters change."""
        if self.sources == sources:
            return False
        self.sources = sources
        self.day_lows.clear()
        self.low = None
        self.cycles.clear()
        self._previous = None
        self._matching_days = 0
        self._break_cycle()
        return True

    def _learn_low(self, today: str) -> None:
        finished_days = [self.day_lows[day] for day in sorted(self.day_lows) if day < today]
        recent = finished_days[-REQUIRED_DAYS:]
        center = median(recent) if len(recent) == REQUIRED_DAYS else None
        if self.low is not None and center is not None and all(
            abs(soc - center) <= LOW_TOLERANCE for soc in recent
        ):
            low = center
        elif self.low is not None and (self.cycles or sum(
            abs(soc - self.low) <= LOW_TOLERANCE for soc in finished_days
        ) >= REQUIRED_DAYS):
            return
        else:
            support = {
                candidate: sum(abs(soc - candidate) <= LOW_TOLERANCE for soc in finished_days)
                for candidate in sorted(set(finished_days))
            }
            self._matching_days = max(support.values(), default=0)
            low = next((candidate for candidate, days in support.items() if days >= REQUIRED_DAYS), None)
        if low == self.low or (low is not None and self.low is not None
                               and abs(low - self.low) <= LOW_TOLERANCE):
            return
        self.low = low
        self.cycles.clear()
        self._cycle = None

    def observe(
        self, now: datetime, soc: float | None,
        counters: tuple[float | None, ...],
    ) -> str:
        """Use raw battery meters so accounting and tariff gaps cannot skew RTE."""
        stamp = now.timestamp()
        cutoff = stamp - WINDOW_DAYS * 86400
        first_day = (now.date() - timedelta(days=WINDOW_DAYS - 1)).isoformat()
        today = now.date().isoformat()
        self.day_lows = {day: low for day, low in self.day_lows.items() if day >= first_day}
        self.cycles = [cycle for cycle in self.cycles if cycle["start"] >= cutoff]
        self._learn_low(today)
        if self._cycle is not None and self._cycle.start < cutoff:
            self._cycle = None

        previous = self._previous
        self._previous = None
        if soc is None or not isfinite(soc) or not 0 <= soc <= 100 or any(
            value is None or not isfinite(value) or value < 0 for value in counters
        ):
            self._break_cycle()
            return "waiting_for_meters"

        readings = tuple(float(value) for value in counters)
        self._previous = (stamp, readings)
        if previous is None or not 0 < stamp - previous[0] <= MAX_INTERVAL_SECONDS:
            self._break_cycle()
            return "collecting"
        deltas = tuple(value - old for value, old in zip(readings, previous[1], strict=True))
        if any(delta < 0 for delta in deltas):
            self._break_cycle()
            return "collecting"

        ac, pv, home, exported = deltas
        self._observe_interval(stamp, today, soc, ac + pv, home + exported)
        return "collecting"

    def _break_cycle(self) -> None:
        self._rest = None
        self._cycle = None
        self._since_stop = 0.0

    def _observe_interval(
        self, stamp: float, day: str, soc: float, charge: float, discharge: float,
    ) -> None:
        cycle = self._cycle
        if cycle is not None:
            cycle.charged += charge
            cycle.discharged += discharge
            cycle.peak = max(cycle.peak, soc)
        if charge > REST_KWH:
            self._since_stop = 0.0
        if discharge > charge:
            self._since_stop += discharge

        rest = self._rest
        if rest is not None:
            rest.low = min(rest.low, soc)
            rest.high = max(rest.high, soc)
            rest.energy += charge + discharge
        if rest is None or rest.energy > REST_KWH or rest.high - rest.low > LOW_TOLERANCE:
            self._rest = Rest(stamp, soc, soc)
            return
        if stamp - rest.since < REST_SECONDS:
            return

        stopped = self._since_stop >= MIN_STOP_DISCHARGE_KWH
        if stopped:
            self.day_lows[day] = min(self.day_lows.get(day, soc), soc)
            self._since_stop = 0.0
        if self.low is None:
            return
        if stopped and soc < self.low - LOW_TOLERANCE:
            self._cycle = None
        if abs(soc - self.low) > LOW_TOLERANCE:
            return
        if cycle is None:
            self._cycle = Cycle(stamp, soc, soc)
        elif stopped:
            if (
                min(cycle.charged, cycle.discharged) >= MIN_CYCLE_KWH
                and cycle.peak - max(cycle.low, soc) >= MIN_RISE
                and abs(cycle.low - soc) <= LOW_TOLERANCE
            ):
                self.cycles.append({
                    "start": cycle.start,
                    "charged": cycle.charged, "discharged": cycle.discharged,
                })
            self._cycle = Cycle(stamp, soc, soc)

    def summary(self, status: str) -> dict:
        usable = [cycle for cycle in self.cycles if cycle["discharged"] - cycle["charged"] <= 1e-9]
        count = len(usable)
        charged = sum(cycle["charged"] for cycle in usable)
        discharged = sum(cycle["discharged"] for cycle in usable)
        return {
            "status": status, "low_soc": self.low, "window_days": WINDOW_DAYS,
            "matching_days": self._matching_days, "required_days": REQUIRED_DAYS,
            "cycles": count, "required_cycles": REQUIRED_CYCLES,
            "rejected_cycles": len(self.cycles) - count,
            "rest_minutes": REST_SECONDS // 60, "min_rise": MIN_RISE,
            "min_cycle_kwh": MIN_CYCLE_KWH, "low_tolerance": LOW_TOLERANCE,
            "charged_kwh": charged, "discharged_kwh": discharged,
            "value": discharged / charged if count >= REQUIRED_CYCLES else None,
        }
