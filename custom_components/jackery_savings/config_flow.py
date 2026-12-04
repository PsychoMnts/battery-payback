"""Configuration flow for Jackery Savings Analyser."""
from __future__ import annotations

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.helpers import selector

from .const import (
    CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_EXPORT_PRICE,
    CONF_GRID_EXPORT, CONF_GRID_IMPORT, CONF_LOAD, CONF_PRICE,
    CONF_ROUND_TRIP_EFFICIENCY, CONF_SOLAR, DOMAIN,
)


def _schema(defaults: dict | None = None) -> vol.Schema:
    defaults = defaults or {}
    entity = selector.EntitySelector(selector.EntitySelectorConfig(
        domain="sensor", multiple=False,
    ))
    fields = {}
    for key in (CONF_BATTERY_CHARGE, CONF_BATTERY_DISCHARGE, CONF_GRID_IMPORT, CONF_PRICE):
        fields[vol.Required(key, default=defaults[key]) if defaults.get(key) else vol.Required(key)] = entity
    for key in (CONF_SOLAR, CONF_GRID_EXPORT, CONF_LOAD, CONF_EXPORT_PRICE):
        fields[vol.Optional(key, default=defaults[key]) if defaults.get(key) else vol.Optional(key)] = entity
    efficiency = vol.All(vol.Coerce(float), vol.Range(min=0.1, max=1.0))
    fields[vol.Required(CONF_ROUND_TRIP_EFFICIENCY, default=defaults.get(CONF_ROUND_TRIP_EFFICIENCY, 0.9))] = efficiency
    return vol.Schema(fields)


class JackerySavingsConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow."""
    VERSION = 1

    async def async_step_user(self, user_input: dict | None = None):
        if user_input is not None:
            await self.async_set_unique_id("jackery_savings")
            self._abort_if_unique_id_configured()
            return self.async_create_entry(title="Jackery Savings Analyser", data=user_input)
        return self.async_show_form(step_id="user", data_schema=_schema())

    @staticmethod
    def async_get_options_flow(config_entry):
        return JackerySavingsOptionsFlow()


class JackerySavingsOptionsFlow(config_entries.OptionsFlow):
    """Handle options updates."""
    async def async_step_init(self, user_input: dict | None = None):
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)
        merged = {**self.config_entry.data, **self.config_entry.options}
        return self.async_show_form(step_id="init", data_schema=_schema(merged))
