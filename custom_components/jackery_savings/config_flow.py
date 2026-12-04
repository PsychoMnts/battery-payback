"""Configuration flow for Jackery Savings Analyser."""
from __future__ import annotations

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.helpers import selector

from .const import (
    CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_BATTERY_EXPORT,
    CONF_ENERGY_TAX, CONF_EXPORT_PRICE, CONF_GRID_EXPORT, CONF_GRID_IMPORT,
    CONF_PRICE, CONF_PURCHASE_FEE, CONF_PV_CHARGE, CONF_ROUND_TRIP_EFFICIENCY,
    CONF_SALE_FEE, CONF_SOLAR, DOMAIN,
)
from .tariffs import DEFAULT_PURCHASE_FEE, DEFAULT_SALE_FEE_2026, ENERGY_TAX_2027

REQUIRED_METERS = (CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_GRID_IMPORT)
OPTIONAL_METERS = (CONF_SOLAR, CONF_GRID_EXPORT, CONF_PV_CHARGE, CONF_BATTERY_EXPORT)
SOC = "battery_soc"
PURCHASE_DATE = "battery_purchase_date"
PURCHASE_COST = "battery_purchase_cost"
OPTIONAL_ENTITIES = (*OPTIONAL_METERS, CONF_EXPORT_PRICE, SOC, PURCHASE_DATE)


def _schema(defaults: dict | None = None) -> vol.Schema:
    defaults = defaults or {}
    meter = selector.EntitySelector(selector.EntitySelectorConfig(
        filter=[selector.EntityFilterSelectorConfig(domain="sensor", device_class="energy")],
    ))
    price = selector.EntitySelector(selector.EntitySelectorConfig(domain="sensor"))
    fields = {}
    for key in (*REQUIRED_METERS, *OPTIONAL_METERS, CONF_PRICE, CONF_EXPORT_PRICE):
        marker = vol.Optional if key in OPTIONAL_ENTITIES else vol.Required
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
    for key, default, minimum, maximum in (
        (CONF_ROUND_TRIP_EFFICIENCY, 0.9, 0.1, 1.0),
        (CONF_SALE_FEE, DEFAULT_SALE_FEE_2026, 0, 1),
        (CONF_PURCHASE_FEE, DEFAULT_PURCHASE_FEE, 0, 1),
        (CONF_ENERGY_TAX, ENERGY_TAX_2027, 0, 1),
    ):
        fields[vol.Required(key, default=defaults.get(key, default))] = vol.All(
            vol.Coerce(float), vol.Range(min=minimum, max=maximum)
        )
    return vol.Schema(fields)


def _distinct_meters(user_input: dict) -> bool:
    selected = [user_input[key] for key in (*REQUIRED_METERS, *OPTIONAL_METERS) if user_input.get(key)]
    return len(selected) == len(set(selected))


class JackerySavingsConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow."""
    VERSION = 1

    async def async_step_user(self, user_input: dict | None = None):
        if user_input is not None and _distinct_meters(user_input):
            await self.async_set_unique_id("jackery_savings")
            self._abort_if_unique_id_configured()
            return self.async_create_entry(title="Jackery Savings Analyser", data=user_input)
        return self.async_show_form(
            step_id="user", data_schema=_schema(user_input),
            errors={"base": "duplicate_meter"} if user_input is not None else None,
        )

    @staticmethod
    def async_get_options_flow(config_entry):
        return JackerySavingsOptionsFlow()


class JackerySavingsOptionsFlow(config_entries.OptionsFlow):
    """Handle options updates."""
    async def async_step_init(self, user_input: dict | None = None):
        if user_input is not None and _distinct_meters(user_input):
            # An empty option must override the original config entry value.
            data = {**dict.fromkeys((*OPTIONAL_ENTITIES, PURCHASE_COST)), **user_input}
            data[PURCHASE_COST] = data[PURCHASE_COST] or 0
            return self.async_create_entry(title="", data=data)
        merged = {**self.config_entry.data, **self.config_entry.options}
        return self.async_show_form(
            step_id="init", data_schema=_schema(user_input if user_input is not None else merged),
            errors={"base": "duplicate_meter"} if user_input is not None else None,
        )
