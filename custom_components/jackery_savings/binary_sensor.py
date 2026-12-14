"""Data quality and input health indicators."""
from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .const import DOMAIN, INTEGRATION_NAME

async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities) -> None:
    async_add_entities([InputHealth(hass.data[DOMAIN][entry.entry_id], entry)])

class InputHealth(CoordinatorEntity, BinarySensorEntity):
    _attr_has_entity_name = True
    _attr_name = "Meetdata compleet"
    _unrecorded_attributes = frozenset({"dashboard_periods", "battery_samples", "soc_boundaries"})
    def __init__(self, coordinator, entry):
        super().__init__(coordinator)
        self._entry_id = entry.entry_id
        self._attr_unique_id = f"{entry.entry_id}_input_health"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)}, name=INTEGRATION_NAME, manufacturer="Community")
    @property
    def is_on(self):
        return bool(self.coordinator.data and all(self.coordinator.data["inputs_available"].get(k) for k in ("battery_charge", "battery_discharge", "grid_import", "price")))
    @property
    def extra_state_attributes(self):
        data = self.coordinator.data or {}
        return {
            "jackery_savings_entry": self._entry_id,
            "jackery_savings_metric": "input_health",
            "inputs_available": data.get("inputs_available", {}),
            "meter_issues": data.get("meter_issues", {}),
            "inputs_configured": {
                **{
                    key: bool(self.coordinator.config.get(key))
                    for key in ("solar", "grid_export", "pv_charge", "battery_export", "battery_soc")
                },
                "export_price": bool(self.coordinator.export_sensor),
            },
            "accounting_quality": data.get("data_quality"),
            "contract": self.coordinator.contract,
            "contract_estimate": data.get("contract_estimate"),
            "billing_regime": data.get("billing_regime"),
            "current_price": data.get("current_price"),
            "export_rate_source": data.get("export_rate_source"),
            "observed_tax_correction": data.get("observed_tax_correction"),
            "unpriced_import_kwh": data.get("unpriced_import_kwh"),
            "unpriced_export_kwh": data.get("unpriced_export_kwh"),
            "current_export_price": data.get("current_export_price"),
            "dashboard_periods": data.get("dashboard_periods"),
            "battery_samples": data.get("battery_samples"),
            "battery_efficiency": data.get("battery_efficiency"),
            "soc_boundaries": data.get("soc_boundaries"),
            "investment": data.get("investment"),
            "settings_url": f"/config/integrations/integration/{DOMAIN}",
            "round_trip_efficiency": data.get("round_trip_efficiency"),
            "last_measurement": data.get("last_updated"),
        }
