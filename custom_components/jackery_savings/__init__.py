"""Battery Payback integration."""
from __future__ import annotations

import logging

from homeassistant.components.frontend import async_remove_panel
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN, INTEGRATION_NAME, PLATFORMS
from .contract_api import async_register_contract_api
from .contracts import ContractSchedule
from .coordinator import JackerySavingsCoordinator
from .dashboard import PANEL_PATH, async_register_assets, async_register_dashboard

_LOGGER = logging.getLogger(__name__)
_SCHEDULES = f"{DOMAIN}_contract_schedules"


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Set up the bundled dashboard assets."""
    async_register_contract_api(hass)
    await async_register_assets(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up a configured entry."""
    schedules = hass.data.setdefault(_SCHEDULES, {})
    schedule = schedules.get(entry.entry_id)
    config = {**entry.data, **entry.options}
    if schedule is None:
        schedule = schedules[entry.entry_id] = ContractSchedule(hass, entry.entry_id, config)
    else:
        await schedule.async_configure(config)
    coordinator = JackerySavingsCoordinator(hass, entry, schedule)
    await coordinator.async_config_entry_first_refresh()
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    try:
        await async_register_dashboard(hass, entry.entry_id)
    except ValueError as err:
        _LOGGER.warning("Kan het Battery Payback-dashboard niet toevoegen: %s", err)
    else:
        entry.async_on_unload(lambda: async_remove_panel(hass, PANEL_PATH))
    if entry.title == "Jackery Savings Analyser":
        hass.config_entries.async_update_entry(entry, title=INTEGRATION_NAME)
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    return True


async def _async_update_listener(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload an entry."""
    if unload_ok := await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        hass.data[DOMAIN].pop(entry.entry_id)
    return unload_ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    hass.data.get(_SCHEDULES, {}).pop(entry.entry_id, None)
