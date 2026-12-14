"""Energy and cost accounting coordinator.

Accounting is based on differences between cumulative kWh sensors. Monetary
figures are estimates at the price visible when a difference is sampled.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime
from math import isfinite

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator

from homeassistant.util import dt as dt_util

from .analysis_data import BatteryActivity
from .const import INTEGRATION_NAME, SCAN_INTERVAL
from .contracts import CUSTOM_ANNUAL_COSTS, CUSTOM_RATES, LEGACY_ID, ContractSchedule
from .custom_contract import (
    CUSTOM_SUPPLIER, annual_export_brackets,
    annual_export_cost, custom_import_rate,
)
from .efficiency import BatteryEfficiency
from .periods import PeriodTotals, correct_legacy_solar_value
from .tariffs import END_OF_SALDERING, SUPPLIER_PROFILES, VAT_FACTOR, ExportRate

_LOGGER = logging.getLogger(__name__)
BATTERY_METERS = ("battery_charge", "pv_charge", "battery_discharge", "battery_export")


class JackerySavingsCoordinator(DataUpdateCoordinator[dict]):
    """Collect sensor deltas and accumulate transparent estimates."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, schedule: ContractSchedule | None = None) -> None:
        super().__init__(hass, _LOGGER, name=INTEGRATION_NAME, update_interval=SCAN_INTERVAL)
        self.entry = entry
        self.config = {**entry.data, **entry.options}
        self.schedule = schedule if schedule is not None else ContractSchedule(hass, entry.entry_id, self.config)
        self.contract: dict = {}
        self.export_sensor: str | None = None
        self.last_pricing_key: str | None = None
        self.last_contract_id: str | None = None
        self.contract_year_totals: dict = {}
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
        self.battery_efficiency = BatteryEfficiency()
        self._loaded = False

    async def _async_update_data(self) -> dict:
        if not self._loaded:
            await self.schedule.async_load()
            saved = await self.store.async_load()
            if saved:
                self.totals.update(saved.get("totals", {}))
                self.previous = saved.get("previous", {})
                self.last_pricing_key = saved.get("last_pricing_key")
                self.last_contract_id = saved.get("last_contract_id")
                self.contract_year_totals = saved.get("contract_year_totals", {})
                self.previous_entities = saved.get("previous_entities", {})
                self.periods.restore(saved.get("periods", {}))
                self.activity.restore(saved.get("activity", {}))
                self.battery_efficiency.restore(saved.get("battery_efficiency", {}))
                if not saved.get("legacy_solar_values_corrected"):
                    solar_configured = bool(self.config.get("solar"))
                    correct_legacy_solar_value(self.totals, solar_configured=solar_configured)
                    self.periods.correct_legacy_solar_values(solar_configured=solar_configured)
            self._loaded = True
        now = dt_util.now()
        day = now.date()
        active = self.schedule.active(day)
        revision = self.schedule.revision
        managed = revision > 0
        supplier = active["supplier"] if active is not None else None
        tariffs = active["tariffs"] if active is not None else {}
        custom = supplier == CUSTOM_SUPPLIER
        tibber = SUPPLIER_PROFILES.get(supplier)
        import_sensor = tariffs.get("import_sensor" if custom else "price")
        self.export_sensor = tariffs.get("export_sensor" if custom else "export_price")
        keys = {
            "battery_charge": self.config["battery_charge"],
            "battery_discharge": self.config["battery_discharge"],
            "grid_import": self.config["grid_import"],
            "solar": self.config.get("solar"), "grid_export": self.config.get("grid_export"),
            "pv_charge": self.config.get("pv_charge"),
            "battery_export": self.config.get("battery_export"),
            "price": import_sensor,
            "export_price": self.export_sensor,
        }
        values = {
            key: self._read_state(entity, price=key in ("price", "export_price"))
            if entity else None
            for key, entity in keys.items()
        }
        if custom and tariffs["import_mode"] != "sensor":
            values["price"] = custom_import_rate(tariffs, now)
        required = ("battery_charge", "battery_discharge", "grid_import")
        meter_issues = {key: keys[key] for key in required if values[key] is None}
        price = values["price"]
        efficiency = float(self.config.get("round_trip_efficiency", 0.9))
        if keys["export_price"]:
            rate = ExportRate(values["export_price"], "sensor")
        elif custom:
            value = tariffs.get("export_rate")
            rate = ExportRate(value, "custom_vast" if value is not None else "geen_tarief")
        elif tibber is not None and price is not None:
            rate = tibber.estimate_export_rate(day, price, tariffs)
        else:
            rate = ExportRate(None, "geen_tarief")

        # Keep the dashboard and configuration available during a meter outage.
        # Leave the latest successful baselines and accounting record intact.
        if not meter_issues:
            self._book_interval(now, keys, values, rate, efficiency, active, managed)
        soc_entity = self.config.get("battery_soc")
        meter_entities = [keys[key] for key in BATTERY_METERS]
        sources = [soc_entity, *meter_entities] if soc_entity else []
        rte_changed = self.battery_efficiency.configure(sources)
        rte_status = "no_soc"
        if soc_entity:
            configured_meters = [entity for entity in meter_entities if entity]
            if len(configured_meters) != len(set(configured_meters)):
                rte_status = "duplicate_meters"
            else:
                counters = tuple(values[key] if keys[key] else 0.0 for key in BATTERY_METERS)
                rte_status = self.battery_efficiency.observe(now, self._read_soc(), counters)
        if not meter_issues or soc_entity or rte_changed:
            await self._async_save()
        dashboard_periods = self.periods.dashboard(now)
        dashboard_periods["estimate_coverage"] = {
            "activity_started_on": self.activity.started_on,
            "recovered_spans": self.activity.recovered_spans,
        }
        years = self.periods.buckets["year"]
        if managed and active:
            years = self.contract_year_totals.get(active["id"], {})
        year = years.get("2026", {})
        # Keep the indicative adjustment separate from monthly invoice accrual.
        excess_export = max(
            0.0, year.get("grid_export_kwh", 0.0) - year.get("grid_import_kwh", 0.0)
        )
        correction_rate = tibber.provisional_energy_tax_2026 if tibber else None
        contract_estimate = {}
        metadata = {"id": None, "revision": revision}
        if active is not None:
            metadata.update({key: active[key] for key in ("id", "name", "start", "end", "supplier")})
        if custom:
            brackets = annual_export_brackets(tariffs.get("export_brackets", ""))
            metadata.update(
                supplier_name=tariffs.get("supplier_name", "").strip() or "Custom",
                import_mode=tariffs["import_mode"],
                off_peak_start=tariffs["off_peak_start"],
                off_peak_end=tariffs["off_peak_end"],
                off_peak_weekends=tariffs["off_peak_weekends"],
                rates={key: tariffs.get(key) for key in CUSTOM_RATES},
                annual_costs={key: tariffs.get(key) for key in CUSTOM_ANNUAL_COSTS},
                export_brackets=[[upper if isfinite(upper) else None, cost] for upper, cost in brackets],
            )
            observed_export = years.get(str(day.year), {}).get("grid_export_kwh")
            if brackets and values["grid_export"] is not None and observed_export is not None:
                contract_estimate = {
                    "observed_export": observed_export,
                    "annual_export_cost": annual_export_cost(brackets, observed_export),
                }
        elif tibber is not None:
            metadata.update(
                supplier_name=tibber.name,
                rates={key: tariffs[key] for key in tibber.rate_defaults},
                vat_factor=VAT_FACTOR,
                provisional_energy_tax_2026=correction_rate,
            )
        self.contract = metadata
        return {
            **self.totals,
            "current_price": price,
            "current_export_price": rate.value,
            "export_rate_source": rate.source,
            "round_trip_efficiency": efficiency,
            "billing_regime": "saldering" if now.date() < END_OF_SALDERING else "geen_saldering",
            "observed_tax_correction": excess_export * correction_rate
            if year and keys["grid_export"] and correction_rate is not None else None,
            "contract_estimate": contract_estimate,
            "meter_issues": meter_issues,
            "inputs_available": {key: value is not None for key, value in values.items()},
            "dashboard_periods": dashboard_periods,
            "battery_samples": self.activity.samples,
            "battery_efficiency": self.battery_efficiency.summary(rte_status),
            "soc_boundaries": self.activity.soc,
            "investment": {
                "cost": self.config.get("battery_purchase_cost", 0),
                "date": self.config.get("battery_purchase_date"),
            },
        }

    def _book_interval(
        self, now: datetime, keys: dict, values: dict, rate: ExportRate,
        efficiency: float, active: dict | None, managed: bool,
    ) -> None:
        day = now.date()
        price = values["price"]
        contract_id = active["id"] if active is not None else None
        supplier = active["supplier"] if active is not None else None
        tariffs = active["tariffs"] if active is not None else {}
        custom = supplier == CUSTOM_SUPPLIER
        tibber = SUPPLIER_PROFILES.get(supplier)
        # The tariff at both ends must match before we price a managed interval.
        # Meter totals cannot tell how the energy was split across a switch.
        price_fields = (*CUSTOM_RATES, "import_mode", "import_sensor", "export_sensor",
                        "off_peak_start", "off_peak_end", "off_peak_weekends") if custom else (
            "price", "export_price", *(tibber.rate_defaults if tibber else ()),
        )
        pricing_key = (json.dumps([contract_id, supplier, *(tariffs.get(key) for key in price_fields)])
                       if active is not None and price is not None else None)
        same_pricing = pricing_key is not None and pricing_key == self.last_pricing_key
        price_interval = not managed or same_pricing
        self.last_pricing_key = pricing_key
        import_value = price if price is not None and price_interval else 0.0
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
        monetary_export_rate = rate.value if rate.value is not None and price_interval else 0.0
        export_value = solar_export * monetary_export_rate
        pv_transfer_value = solar_to_battery * monetary_export_rate
        battery_pv_cost = pv_transfer_value if keys["solar"] else pv_charge * monetary_export_rate
        increments = {
            "battery_charge_kwh": grid_charge + pv_charge,
            "battery_discharge_kwh": home_discharge + battery_export,
            "battery_charge_cost": grid_charge * import_value + battery_pv_cost,
            "battery_discharge_value": home_discharge * import_value + battery_export * monetary_export_rate,
            "unpriced_export_kwh": export if rate.value is None or not price_interval else 0.0,
            "unpriced_import_kwh": deltas.get("grid_import", 0.0)
            if price is None or not price_interval else 0.0,
            "grid_import_kwh": deltas.get("grid_import", 0.0),
            "grid_export_kwh": export,
            "solar_generation_kwh": solar,
            "solar_direct_kwh": direct_solar,
            "solar_export_value": export_value,
            "solar_to_battery_value": pv_transfer_value,
            "solar_savings": direct_solar * import_value + export_value + pv_transfer_value,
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
        complete = all(key in deltas for key in BATTERY_METERS if keys[key])
        priced = price is not None and price_interval and (
            rate.value is not None or not (keys["pv_charge"] or keys["battery_export"])
        )
        if managed and LEGACY_ID not in self.contract_year_totals:
            self.contract_year_totals[LEGACY_ID] = {
                year: {key: values.get(key, 0.0) for key in ("grid_import_kwh", "grid_export_kwh")}
                for year, values in self.periods.buckets["year"].items()
            }
        if (managed and contract_id is not None and contract_id == self.last_contract_id
                and ("grid_import" in deltas or "grid_export" in deltas)):
            years = self.contract_year_totals.setdefault(contract_id, {})
            yearly = years.setdefault(str(day.year), {})
            for key in ("grid_import_kwh", "grid_export_kwh"):
                yearly[key] = yearly.get(key, 0.0) + increments[key]
        self.last_contract_id = contract_id
        if deltas:
            self.periods.add(now, {
                **increments,
                "observed_seconds": elapsed if consecutive and complete and priced else 0,
            })
        self.activity.add(now, price if price_interval else None, deltas, self._read_soc(), consecutive and complete, previous_time)
        self.totals["last_updated"] = now.isoformat()
        self.totals["data_quality"] = "estimated"

    async def _async_save(self) -> None:
        await self.store.async_save({
            "legacy_solar_values_corrected": True,
            "totals": self.totals,
            "previous": self.previous,
            "previous_entities": self.previous_entities,
            "last_pricing_key": self.last_pricing_key,
            "last_contract_id": self.last_contract_id,
            "contract_year_totals": self.contract_year_totals,
            "periods": self.periods.as_dict(),
            "activity": self.activity.as_dict(),
            "battery_efficiency": self.battery_efficiency.as_dict(),
        })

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
