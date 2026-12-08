"""Configuration flow for Battery Payback."""
from __future__ import annotations

from datetime import time
from math import isfinite

from homeassistant import config_entries
from homeassistant.helpers import selector

try:
    import probatio as vol
except ImportError:
    import voluptuous as vol

from .const import (
    CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_BATTERY_EXPORT,
    CONF_ENERGY_SUPPLIER, CONF_EXPORT_PRICE, CONF_GRID_EXPORT, CONF_GRID_IMPORT,
    CONF_PRICE, CONF_PV_CHARGE, CONF_ROUND_TRIP_EFFICIENCY, CONF_SOLAR, DOMAIN,
    INTEGRATION_NAME,
)
from .custom_contract import CONF_CUSTOM_CONTRACT, CUSTOM_SUPPLIER, annual_export_brackets
from .tariffs import DEFAULT_SUPPLIER, SUPPLIER_PROFILES

REQUIRED_METERS = (CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_GRID_IMPORT)
OPTIONAL_METERS = (CONF_SOLAR, CONF_GRID_EXPORT, CONF_PV_CHARGE, CONF_BATTERY_EXPORT)
SOC = "battery_soc"
PURCHASE_DATE = "battery_purchase_date"
PURCHASE_COST = "battery_purchase_cost"
OPTIONAL_ENTITIES = (*OPTIONAL_METERS, SOC, PURCHASE_DATE)
TIBBER = SUPPLIER_PROFILES[DEFAULT_SUPPLIER]
SUPPLIERS = {DEFAULT_SUPPLIER: TIBBER.name, CUSTOM_SUPPLIER: "Custom"}


def _meter_schema(defaults: dict, supplier: str | None) -> vol.Schema:
    meter = selector.EntitySelector(selector.EntitySelectorConfig(
        filter=[selector.EntityFilterSelectorConfig(domain="sensor", device_class="energy")],
    ))
    price = selector.EntitySelector(selector.EntitySelectorConfig(domain="sensor"))
    fields = {}
    price_keys = (CONF_PRICE, CONF_EXPORT_PRICE) if supplier == DEFAULT_SUPPLIER else ()
    for key in (*REQUIRED_METERS, *OPTIONAL_METERS, *price_keys):
        marker = vol.Required if key in (*REQUIRED_METERS, CONF_PRICE) else vol.Optional
        description = {"suggested_value": defaults[key]} if defaults.get(key) else None
        fields[marker(key, description=description)] = (
            price if key in (CONF_PRICE, CONF_EXPORT_PRICE) else meter
        )
    for key, field_selector in (
        (SOC, selector.EntitySelector(selector.EntitySelectorConfig(
            filter=[selector.EntityFilterSelectorConfig(domain="sensor", unit_of_measurement="%")],
        ))),
        (PURCHASE_DATE, selector.DateSelector()),
    ):
        description = {"suggested_value": defaults[key]} if defaults.get(key) else None
        fields[vol.Optional(key, description=description)] = field_selector
    fields[vol.Optional(PURCHASE_COST, default=defaults.get(PURCHASE_COST, 0))] = (
        selector.NumberSelector(selector.NumberSelectorConfig(
            min=0, max=1000000, step=0.01, mode=selector.NumberSelectorMode.BOX,
            unit_of_measurement="€",
        ))
    )
    rate_defaults = TIBBER.rate_defaults if supplier == DEFAULT_SUPPLIER else {}
    for key, default in {CONF_ROUND_TRIP_EFFICIENCY: 0.9, **rate_defaults}.items():
        fields[vol.Required(key, default=defaults.get(key, default))] = vol.All(
            vol.Coerce(float),
            vol.Range(min=0.1 if key == CONF_ROUND_TRIP_EFFICIENCY else 0, max=1),
        )
    return vol.Schema(fields)


def _custom_schema(defaults: dict) -> vol.Schema:
    def optional(key):
        description = {"suggested_value": defaults[key]} if key in defaults else None
        return vol.Optional(key, description=description)

    fields = {
        optional("supplier_name"): selector.TextSelector(),
        vol.Required("import_mode", default=defaults.get("import_mode", "single")): (
            selector.SelectSelector(selector.SelectSelectorConfig(
                options=["single", "dual", "sensor"],
                translation_key="custom_import_mode",
            ))
        ),
    }
    per_kwh = selector.NumberSelector(selector.NumberSelectorConfig(
        step="any", mode=selector.NumberSelectorMode.BOX, unit_of_measurement="€/kWh",
    ))
    annual = selector.NumberSelector(selector.NumberSelectorConfig(
        step=0.01, mode=selector.NumberSelectorMode.BOX, unit_of_measurement="€/jaar",
    ))
    price = selector.EntitySelector(selector.EntitySelectorConfig(domain="sensor"))
    fields.update({
        optional("single_rate"): per_kwh,
        optional("peak_rate"): per_kwh,
        optional("off_peak_rate"): per_kwh,
        vol.Required("off_peak_start", default=defaults.get("off_peak_start", "23:00")): selector.TextSelector(),
        vol.Required("off_peak_end", default=defaults.get("off_peak_end", "07:00")): selector.TextSelector(),
        vol.Required("off_peak_weekends", default=defaults.get("off_peak_weekends", True)): selector.BooleanSelector(),
        optional("import_sensor"): price,
        optional("export_rate"): per_kwh,
        optional("export_sensor"): price,
        optional("annual_supply_cost"): annual,
        optional("annual_grid_cost"): annual,
        optional("annual_tax_credit"): annual,
        optional("export_brackets"): selector.TextSelector(selector.TextSelectorConfig(multiline=True)),
    })
    return vol.Schema(fields)


def _custom_errors(values: dict) -> dict[str, str]:
    required = {
        "single": ("single_rate",), "dual": ("peak_rate", "off_peak_rate"),
        "sensor": ("import_sensor",),
    }
    errors = {key: "required_tariff" for key in required[values["import_mode"]] if key not in values}
    for key in ("single_rate", "peak_rate", "off_peak_rate", "export_rate",
                "annual_supply_cost", "annual_grid_cost", "annual_tax_credit"):
        if key in values and not isfinite(values[key]):
            errors[key] = "invalid_tariff"
    if values["import_mode"] == "dual":
        hours = {}
        for key in ("off_peak_start", "off_peak_end"):
            try:
                hours[key] = time.fromisoformat(values[key])
                if hours[key].isoformat(timespec="minutes") != values[key]:
                    errors[key] = "invalid_time"
            except ValueError:
                errors[key] = "invalid_time"
        if len(hours) == 2 and hours["off_peak_start"] == hours["off_peak_end"]:
            errors["off_peak_end"] = "invalid_time"
    try:
        annual_export_brackets(values.get("export_brackets", ""))
    except ValueError:
        errors["export_brackets"] = "invalid_brackets"
    return errors


def _distinct_meters(user_input: dict) -> bool:
    selected = [user_input[key] for key in (*REQUIRED_METERS, *OPTIONAL_METERS) if user_input.get(key)]
    return len(selected) == len(set(selected))


class _ContractFlow:
    @property
    def _defaults(self) -> dict:
        return {}

    async def _async_supplier(self, step_id: str, user_input: dict | None):
        if user_input is not None:
            self._supplier = user_input[CONF_ENERGY_SUPPLIER]
            return await self.async_step_meters()
        return self.async_show_form(step_id=step_id, data_schema=vol.Schema({
            vol.Required(CONF_ENERGY_SUPPLIER, default=self._defaults.get(
                CONF_ENERGY_SUPPLIER, DEFAULT_SUPPLIER,
            )): selector.SelectSelector(selector.SelectSelectorConfig(
                options=[selector.SelectOptionDict(value=key, label=name) for key, name in SUPPLIERS.items()],
                mode=selector.SelectSelectorMode.DROPDOWN,
            )),
        }))

    async def async_step_meters(self, user_input: dict | None = None):
        if user_input is not None and _distinct_meters(user_input):
            optional_keys = (*OPTIONAL_ENTITIES, PURCHASE_COST)
            if self._supplier == DEFAULT_SUPPLIER:
                optional_keys = (*optional_keys, CONF_EXPORT_PRICE)
            self._meters = {**dict.fromkeys(optional_keys), **user_input}
            self._meters[PURCHASE_COST] = self._meters[PURCHASE_COST] or 0
            if self._supplier == CUSTOM_SUPPLIER:
                return await self.async_step_custom()
            return await self._async_save({})
        return self.async_show_form(
            step_id="meters",
            data_schema=_meter_schema(user_input if user_input is not None else self._defaults, self._supplier),
            errors={"base": "duplicate_meter"} if user_input is not None else None,
        )

    async def async_step_custom(self, user_input: dict | None = None):
        errors = _custom_errors(user_input) if user_input is not None else None
        if user_input is not None and not errors:
            return await self._async_save({CONF_CUSTOM_CONTRACT: user_input})
        return self.async_show_form(
            step_id="custom",
            data_schema=_custom_schema(user_input if user_input is not None else self._defaults.get(
                CONF_CUSTOM_CONTRACT, {},
            )),
            errors=errors,
        )

    def _settings(self, contract: dict) -> dict:
        if self._supplier is None:
            return self._meters
        return {CONF_ENERGY_SUPPLIER: self._supplier, **self._meters, **contract}


class JackerySavingsConfigFlow(_ContractFlow, config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow."""
    VERSION = 1

    async def async_step_user(self, user_input: dict | None = None):
        return await self._async_supplier("user", user_input)

    async def _async_save(self, contract: dict):
        await self.async_set_unique_id("jackery_savings")
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title=INTEGRATION_NAME, data=self._settings(contract))

    @staticmethod
    def async_get_options_flow(config_entry):
        return JackerySavingsOptionsFlow()


class JackerySavingsOptionsFlow(_ContractFlow, config_entries.OptionsFlow):
    """Handle options updates."""
    async def async_step_init(self, user_input: dict | None = None):
        coordinator = self.hass.data.get(DOMAIN, {}).get(self.config_entry.entry_id)
        if coordinator is not None and coordinator.schedule.revision:
            self._supplier = None
            return await self.async_step_meters()
        return await self._async_supplier("init", user_input)

    @property
    def _defaults(self) -> dict:
        return {**self.config_entry.data, **self.config_entry.options}

    async def _async_save(self, contract: dict):
        return self.async_create_entry(
            title="", data={**self.config_entry.options, **self._settings(contract)},
        )
