"""Configure energy sensors and battery settings for Battery Payback."""
from __future__ import annotations

from homeassistant import config_entries
from homeassistant.helpers import selector

try:
    import probatio as vol
except ImportError:
    import voluptuous as vol

from .const import (
    CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_BATTERY_EXPORT,
    CONF_GRID_EXPORT, CONF_GRID_IMPORT, CONF_PV_CHARGE, CONF_ROUND_TRIP_EFFICIENCY,
    CONF_SOLAR, DOMAIN, INTEGRATION_NAME,
)

REQUIRED_METERS = (CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_GRID_IMPORT)
OPTIONAL_METERS = (CONF_SOLAR, CONF_GRID_EXPORT, CONF_PV_CHARGE, CONF_BATTERY_EXPORT)
SOC = "battery_soc"
PURCHASE_DATE = "battery_purchase_date"
PURCHASE_COST = "battery_purchase_cost"
OPTIONAL_ENTITIES = (*OPTIONAL_METERS, SOC, PURCHASE_DATE)


def _meter_schema(defaults: dict) -> vol.Schema:
    meter = selector.EntitySelector(selector.EntitySelectorConfig(filter=[
        selector.EntityFilterSelectorConfig(domain="sensor", device_class="energy"),
        selector.EntityFilterSelectorConfig(
            domain="sensor", unit_of_measurement=["Wh", "kWh", "MWh", "kW·h"],
        ),
    ]))
    fields = {}
    for key in (*REQUIRED_METERS, *OPTIONAL_METERS):
        marker = vol.Required if key in REQUIRED_METERS else vol.Optional
        description = {"suggested_value": defaults[key]} if defaults.get(key) else None
        fields[marker(key, description=description)] = meter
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
    fields[vol.Required(
        CONF_ROUND_TRIP_EFFICIENCY, default=defaults.get(CONF_ROUND_TRIP_EFFICIENCY, 0.9),
    )] = vol.All(vol.Coerce(float), vol.Range(min=0.1, max=1))
    return vol.Schema(fields)


def _meter_errors(user_input: dict | None) -> dict[str, str] | None:
    if user_input is None:
        return None
    selected = [user_input[key] for key in (*REQUIRED_METERS, *OPTIONAL_METERS) if user_input.get(key)]
    return {"base": "duplicate_meter"} if len(selected) != len(set(selected)) else None


class JackerySavingsConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Set up meters before the contract is configured in the dashboard."""

    VERSION = 1

    async def async_step_user(self, user_input: dict | None = None):
        errors = _meter_errors(user_input)
        if user_input is not None and not errors:
            await self.async_set_unique_id(DOMAIN)
            self._abort_if_unique_id_configured()
            return self.async_create_entry(title=INTEGRATION_NAME, data=user_input)
        return self.async_show_form(
            step_id="user", data_schema=_meter_schema(user_input or {}), errors=errors,
        )

    @staticmethod
    def async_get_options_flow(config_entry):
        return JackerySavingsOptionsFlow()


class JackerySavingsOptionsFlow(config_entries.OptionsFlow):
    """Expose sensor repair even if the integration has not loaded."""

    async def async_step_init(self, user_input: dict | None = None):
        errors = _meter_errors(user_input)
        if user_input is not None and not errors:
            # Empty optional inputs override values from the original setup.
            options = {**self.config_entry.options, **dict.fromkeys(OPTIONAL_ENTITIES), **user_input}
            options[PURCHASE_COST] = user_input.get(PURCHASE_COST) or 0
            return self.async_create_entry(title="", data=options)
        defaults = {**self.config_entry.data, **self.config_entry.options}
        return self.async_show_form(
            step_id="init", data_schema=_meter_schema(user_input if user_input is not None else defaults),
            errors=errors,
        )
