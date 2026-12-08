"""Register the bundled Home Assistant panel."""

from pathlib import Path

from homeassistant.components import panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import INTEGRATION_NAME

PANEL_PATH = "jackery-savings"
MODULE_URL = "/jackery_savings_assets/dashboard.js"


async def async_register_assets(hass: HomeAssistant) -> None:
    """Serve the bundled script once per Home Assistant process."""
    frontend = Path(__file__).parent / "frontend"
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(
                f"/jackery_savings_assets/{name}", str(frontend / name), cache_headers=False
            )
            for name in ("dashboard.js", "insights.js", "contracts.js")
        ]
    )


async def async_register_dashboard(hass: HomeAssistant, entry_id: str) -> None:
    """Add the dashboard to the Home Assistant sidebar."""
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="jackery-savings-panel",
        sidebar_title=INTEGRATION_NAME,
        sidebar_icon="mdi:battery-charging",
        module_url=MODULE_URL,
        config={"entry_id": entry_id},
    )
