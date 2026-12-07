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

from .analysis_data import BatteryActivity
from .const import CONF_ENERGY_SUPPLIER, INTEGRATION_NAME, SCAN_INTERVAL
from .periods import PeriodTotals, correct_legacy_solar_value
from .tariffs import DEFAULT_SUPPLIER, END_OF_SALDERING, SUPPLIER_PROFILES, VAT_FACTOR, ExportRate

_LOGGER = logging.getLogger(__name__)


class JackerySavingsCoordinator(DataUpdateCoordinator[dict]):
    """Collect sensor deltas and accumulate transparent estimates."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        super().__init__(hass, _LOGGER, name=INTEGRATION_NAME, update_interval=SCAN_INTERVAL)
        self.entry = entry
        self.config = {**entry.data, **entry.options}
        supplier = self.config.get(CONF_ENERGY_SUPPLIER, DEFAULT_SUPPLIER)
        self.supplier_profile = SUPPLIER_PROFILES[supplier]
        self.contract_rates = {
            key: self.config.get(key, default)
            for key, default in self.supplier_profile.rate_defaults.items()
        }
        self.contract = {
            "supplier": supplier,
            "supplier_name": self.supplier_profile.name,
            "rates": self.contract_rates,
            "vat_factor": VAT_FACTOR,
            "provisional_energy_tax_2026": self.supplier_profile.provisional_energy_tax_2026,
        }
        self.store = Store(hass, 1, f"{entry.entry_id}_accounting")
        self.totals = {"battery_charge_kwh": 0.0, "battery_discharge_kwh": 0.0,
                       "battery_charge_cost": 0.0, "battery_discharge_value": 0.0,
                       "solar_generation_kwh": 0.0, "grid_import_kwh": 0.0,
                       "grid_export_kwh": 0.0, "solar_direct_kwh": 0.0,
                       "solar_savings": 0.0, "solar_export_value": 0.0, "last_updated": None}
        self.previous: dict[str, float] = {}
        self.previous_entities: dict[str, str] = {}
        self.periods = PeriodTotals()
        self.activity = BatteryActivity()
        self._loaded = False

    async def _async_update_data(self) -> dict:
        if not self._loaded:
            saved = await self.store.async_load()
            if saved:
                self.totals.update(saved.get("totals", {}))
                self.previous = saved.get("previous", {})
                self.previous_entities = saved.get("previous_entities", {})
                self.periods.restore(saved.get("periods", {}))
                self.activity.restore(saved.get("activity", {}))
                if not saved.get("legacy_solar_values_corrected"):
                    solar_configured = bool(self.config.get("solar"))
                    correct_legacy_solar_value(self.totals, solar_configured=solar_configured)
                    self.periods.correct_legacy_solar_values(solar_configured=solar_configured)
            self._loaded = True
        now = dt_util.now()
        keys = {
            "battery_charge": self.config["battery_charge"],
            "battery_discharge": self.config["battery_discharge"],
            "grid_import": self.config["grid_import"],
            "solar": self.config.get("solar"), "grid_export": self.config.get("grid_export"),
            "pv_charge": self.config.get("pv_charge"),
            "battery_export": self.config.get("battery_export"),
            "price": self.config["price"],
            "export_price": self.config.get("export_price"),
        }
        values = {
            key: self._read_state(entity, price=key in ("price", "export_price"))
            if entity else None
            for key, entity in keys.items()
        }
        missing = [key for key in ("battery_charge", "battery_discharge", "grid_import", "price") if values[key] is None]
        if missing:
            raise UpdateFailed(f"Sensors unavailable or non-numeric: {', '.join(missing)}")

        price = values["price"]
        efficiency = float(self.config.get("round_trip_efficiency", 0.9))
        deltas: dict[str, float] = {}
        for key in (
            "battery_charge", "battery_discharge", "grid_import", "solar",
            "grid_export", "pv_charge", "battery_export",
        ):
            entity = keys[key]
            if self.previous_entities.get(key, entity) != entity:
                self.previous.pop(key, None)
            if entity:
                self.previous_entities[key] = entity
            value = values[key]
            if value is None:
                continue
            old = self.previous.get(key)
            if old is not None and value >= old:
                deltas[key] = value - old
            # A reset or first reading establishes a baseline.
            self.previous[key] = value

        if keys["export_price"]:
            rate = ExportRate(values["export_price"], "sensor")
        else:
            rate = self.supplier_profile.estimate_export_rate(
                now.date(), price, self.contract_rates
            )

        grid_charge = deltas.get("battery_charge", 0.0)
        pv_charge = deltas.get("pv_charge", 0.0)
        home_discharge = deltas.get("battery_discharge", 0.0)
        battery_export = deltas.get("battery_export", 0.0)
        solar = deltas.get("solar", 0.0)
        export = deltas.get("grid_export", 0.0)
        # Allocate measured generation to PV charging before estimating solar export.
        solar_to_battery = min(solar, pv_charge)
        remaining_solar = solar - solar_to_battery
        solar_export = min(remaining_solar, max(0.0, export - battery_export))
        direct_solar = remaining_solar - solar_export
        monetary_export_rate = rate.value if rate.value is not None else 0.0
        export_value = solar_export * monetary_export_rate
        pv_transfer_value = solar_to_battery * monetary_export_rate
        battery_pv_cost = pv_transfer_value if keys["solar"] else pv_charge * monetary_export_rate
        increments = {
            "battery_charge_kwh": grid_charge + pv_charge,
            "battery_discharge_kwh": home_discharge + battery_export,
            "battery_charge_cost": grid_charge * price + battery_pv_cost,
            "battery_discharge_value": home_discharge * price + battery_export * monetary_export_rate,
            "unpriced_export_kwh": export if rate.value is None else 0.0,
            "grid_import_kwh": deltas.get("grid_import", 0.0),
            "grid_export_kwh": export,
            "solar_generation_kwh": solar,
            "solar_direct_kwh": direct_solar,
            "solar_export_value": export_value,
            "solar_to_battery_value": pv_transfer_value,
            "solar_savings": direct_solar * price + export_value + pv_transfer_value,
        }
        for key, increment in increments.items():
            self.totals[key] = self.totals.get(key, 0.0) + increment

        charge = self.totals["battery_charge_kwh"]
        discharge = self.totals["battery_discharge_kwh"]
        self.totals["estimated_battery_loss_kwh"] = discharge / efficiency - discharge
        self.totals["charge_discharge_gap_kwh"] = charge - discharge
        self.totals["battery_net_savings"] = self.totals["battery_discharge_value"] - self.totals["battery_charge_cost"]
        previous_time = dt_util.parse_datetime(self.totals["last_updated"] or "")
        elapsed = now.timestamp() - previous_time.timestamp() if previous_time else 0
        consecutive = 0 < elapsed <= 450
        battery_keys = ("battery_charge", "battery_discharge", "pv_charge", "battery_export")
        complete = all(key in deltas for key in battery_keys if keys[key])
        priced = rate.value is not None or not (keys["pv_charge"] or keys["battery_export"])
        if deltas:
            self.periods.add(now, {
                **increments,
                "observed_seconds": elapsed if consecutive and complete and priced else 0,
            })
        self.activity.add(now, price, deltas, self._read_soc(), consecutive and complete, previous_time)
        self.totals["last_updated"] = now.isoformat()
        self.totals["data_quality"] = "estimated"
        await self.store.async_save({
            "legacy_solar_values_corrected": True,
            "totals": self.totals,
            "previous": self.previous,
            "previous_entities": self.previous_entities,
            "periods": self.periods.as_dict(),
            "activity": self.activity.as_dict(),
        })
        dashboard_periods = self.periods.dashboard(now)
        dashboard_periods["estimate_coverage"] = {
            "activity_started_on": self.activity.started_on,
            "recovered_spans": self.activity.recovered_spans,
        }
        year = self.periods.buckets["year"].get("2026", {})
        # These are observed totals, which may omit earlier months or outages.
        # Keep the indicative adjustment separate from monthly invoice accrual.
        excess_export = max(
            0.0, year.get("grid_export_kwh", 0.0) - year.get("grid_import_kwh", 0.0)
        )
        correction_rate = self.supplier_profile.provisional_energy_tax_2026
        return {
            **self.totals,
            "current_price": price,
            "current_export_price": rate.value,
            "export_rate_source": rate.source,
            "round_trip_efficiency": efficiency,
            "billing_regime": "saldering" if now.date() < END_OF_SALDERING else "geen_saldering",
            "observed_tax_correction": excess_export * correction_rate
            if year and keys["grid_export"] and correction_rate is not None else None,
            "inputs_available": {key: value is not None for key, value in values.items()},
            "dashboard_periods": dashboard_periods,
            "battery_samples": self.activity.samples,
            "soc_boundaries": self.activity.soc,
            "investment": {
                "cost": self.config.get("battery_purchase_cost", 0),
                "date": self.config.get("battery_purchase_date"),
            },
        }

    def _read_soc(self) -> float | None:
        entity_id = self.config.get("battery_soc")
        state = self.hass.states.get(entity_id) if entity_id else None
        if state is None or state.attributes.get("unit_of_measurement") != "%":
            return None
        try:
            value = float(state.state)
        except (TypeError, ValueError):
            return None
        return value if 0 <= value <= 100 else None

    def _read_state(self, entity_id: str, *, price: bool) -> float | None:
        state = self.hass.states.get(entity_id)
        if state is None:
            return None
        unit = (state.attributes.get("unit_of_measurement") or "").lower().replace(" ", "")
        if price:
            factor = {"eur/kwh": 1.0, "€/kwh": 1.0, "eur/mwh": 0.001}.get(unit)
        else:
            factor = {"kwh": 1.0, "kw·h": 1.0, "wh": 0.001, "mwh": 1000.0}.get(unit)
        if factor is None:
            return None
        try:
            value = float(state.state) * factor
            return value if isfinite(value) else None
        except (TypeError, ValueError):
            return None
