"""Energy and cost accounting coordinator.

Accounting is based on differences between cumulative kWh sensors. Monetary
figures are estimates at the price visible when a difference is sampled.
"""
from __future__ import annotations

import logging
from math import isfinite

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from homeassistant.util import dt as dt_util

from .const import SCAN_INTERVAL
from .periods import PeriodTotals

_LOGGER = logging.getLogger(__name__)


class JackerySavingsCoordinator(DataUpdateCoordinator[dict]):
    """Collect sensor deltas and accumulate transparent estimates."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        super().__init__(hass, _LOGGER, name="Jackery Savings Analyser", update_interval=SCAN_INTERVAL)
        self.entry = entry
        self.config = {**entry.data, **entry.options}
        self.store = Store(hass, 1, f"{entry.entry_id}_accounting")
        self.totals = {"battery_charge_kwh": 0.0, "battery_discharge_kwh": 0.0,
                       "battery_charge_cost": 0.0, "battery_discharge_value": 0.0,
                       "solar_generation_kwh": 0.0, "grid_import_kwh": 0.0,
                       "grid_export_kwh": 0.0, "solar_direct_kwh": 0.0,
                       "solar_savings": 0.0, "solar_export_value": 0.0, "last_updated": None}
        self.previous: dict[str, float] = {}
        self.periods = PeriodTotals()
        self._loaded = False

    async def _async_update_data(self) -> dict:
        if not self._loaded:
            saved = await self.store.async_load()
            if saved:
                self.totals.update(saved.get("totals", {}))
                self.previous = saved.get("previous", {})
                self.periods.restore(saved.get("periods", {}))
            self._loaded = True
        now = dt_util.now()
        keys = {
            "battery_charge": self.config["battery_charge"],
            "battery_discharge": self.config["battery_discharge"],
            "grid_import": self.config["grid_import"],
            "solar": self.config.get("solar"), "grid_export": self.config.get("grid_export"),
            "load": self.config.get("load"), "price": self.config["price"],
            "export_price": self.config.get("export_price"),
        }
        values: dict[str, float | None] = {key: self._read_state(entity) if entity else None for key, entity in keys.items()}
        missing = [key for key in ("battery_charge", "battery_discharge", "grid_import", "price") if values[key] is None]
        if missing:
            raise UpdateFailed(f"Sensors unavailable or non-numeric: {', '.join(missing)}")

        price = values["price"]
        efficiency = float(self.config.get("round_trip_efficiency", 0.9))
        deltas: dict[str, float] = {}
        for key in ("battery_charge", "battery_discharge", "grid_import", "solar", "grid_export"):
            value = values[key]
            if value is None:
                continue
            old = self.previous.get(key)
            if old is not None and value >= old:
                deltas[key] = value - old
            # A reset or first reading establishes a baseline.
            self.previous[key] = value

        charged = deltas.get("battery_charge", 0.0)
        discharged = deltas.get("battery_discharge", 0.0)
        solar = deltas.get("solar", 0.0)
        export = deltas.get("grid_export", 0.0)
        direct_solar = max(0.0, solar - export - charged)
        export_price = values["export_price"]
        export_value = export * (export_price if export_price is not None else price)
        increments = {
            "battery_charge_kwh": charged,
            "battery_discharge_kwh": discharged,
            "battery_charge_cost": charged * price,
            "battery_discharge_value": discharged * price,
            "grid_import_kwh": deltas.get("grid_import", 0.0),
            "grid_export_kwh": export,
            "solar_generation_kwh": solar,
            "solar_direct_kwh": direct_solar,
            "solar_export_value": export_value,
            "solar_savings": direct_solar * price + export_value,
        }
        for key, increment in increments.items():
            self.totals[key] += increment

        charge = self.totals["battery_charge_kwh"]
        discharge = self.totals["battery_discharge_kwh"]
        self.totals["estimated_battery_loss_kwh"] = discharge / efficiency - discharge
        self.totals["charge_discharge_gap_kwh"] = charge - discharge
        self.totals["battery_net_savings"] = self.totals["battery_discharge_value"] - self.totals["battery_charge_cost"]
        if deltas:
            self.periods.add(now, increments)
        self.totals["last_updated"] = now.isoformat()
        self.totals["data_quality"] = "estimated"
        await self.store.async_save({
            "totals": self.totals,
            "previous": self.previous,
            "periods": self.periods.as_dict(),
        })
        return {**self.totals, "current_price": price, "current_export_price": values.get("export_price"),
                "round_trip_efficiency": efficiency, "billing_regime": "saldering" if now.year <= 2026 else "geen_saldering",
                "inputs_available": {key: value is not None for key, value in values.items()},
                "measured_load": values.get("load"),
                "dashboard_periods": self.periods.dashboard(now)}

    def _read_state(self, entity_id: str) -> float | None:
        state = self.hass.states.get(entity_id)
        if state is None or state.state in ("unknown", "unavailable", "none", ""):
            return None
        if entity_id in (self.config.get("battery_charge"), self.config.get("battery_discharge"), self.config.get("grid_import"), self.config.get("grid_export"), self.config.get("solar")):
            unit = (state.attributes.get("unit_of_measurement") or "").lower().replace(" ", "")
            if unit not in ("kwh", "kw·h", "kilowatt-hour", "kilowatt hours"):
                return None
        try:
            value = float(state.state)
            return value if isfinite(value) else None
        except (TypeError, ValueError):
            return None
