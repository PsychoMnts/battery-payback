"""Battery Payback integration."""
from __future__ import annotations

import logging

from homeassistant.components.frontend import async_remove_panel
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN, INTEGRATION_NAME, PLATFORMS
from .coordinator import JackerySavingsCoordinator
from .dashboard import PANEL_PATH, async_register_assets, async_register_dashboard

_LOGGER = logging.getLogger(__name__)


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Set up the bundled dashboard assets."""
    await async_register_assets(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up a configured entry."""
    coordinator = JackerySavingsCoordinator(hass, entry)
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
