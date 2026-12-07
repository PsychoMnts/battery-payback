"""Sensors exposed by the accounting coordinator."""
from __future__ import annotations
from dataclasses import dataclass
from homeassistant.components.sensor import SensorEntity, SensorDeviceClass, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfEnergy
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .coordinator import JackerySavingsCoordinator
from .const import DOMAIN, INTEGRATION_NAME

@dataclass(frozen=True)
class Description:
    key: str
    name: str
    unit: str
    device_class: SensorDeviceClass | None = None
    state_class: SensorStateClass | None = None

DESCRIPTIONS = [
    Description("battery_net_savings", "Accu netto bespaard", "EUR", SensorDeviceClass.MONETARY, SensorStateClass.TOTAL),
    Description("battery_charge_cost", "Accu laadkosten", "EUR", SensorDeviceClass.MONETARY, SensorStateClass.TOTAL),
    Description("battery_discharge_value", "Waarde accu-ontlading", "EUR", SensorDeviceClass.MONETARY, SensorStateClass.TOTAL),
    Description("solar_savings", "Zonnepanelen bespaard (geschat)", "EUR", SensorDeviceClass.MONETARY, SensorStateClass.TOTAL),
    Description("solar_direct_kwh", "Zonne-energie direct gebruikt (geschat)", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
    Description("estimated_battery_loss_kwh", "Conversieverlies (model)", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
    Description("charge_discharge_gap_kwh", "Laad-ontlaadverschil (incl. SOC-wijziging)", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY),
    Description("solar_to_battery_value", "Waarde zonnestroom naar accu (geschat)", "EUR", SensorDeviceClass.MONETARY, SensorStateClass.TOTAL),
    Description("solar_export_value", "Waarde teruglevering (geschat)", "EUR", SensorDeviceClass.MONETARY, SensorStateClass.TOTAL),
    Description("battery_charge_kwh", "Accu geladen", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
    Description("battery_discharge_kwh", "Accu ontladen", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
    Description("grid_import_kwh", "Netafname gemeten", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
    Description("grid_export_kwh", "Teruglevering gemeten", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
    Description("solar_generation_kwh", "Zonne-opwek gemeten", UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, SensorStateClass.TOTAL_INCREASING),
]

async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities) -> None:
    coordinator: JackerySavingsCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(JackerySavingsSensor(coordinator, entry, desc) for desc in DESCRIPTIONS)

class JackerySavingsSensor(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True
    def __init__(self, coordinator, entry, description: Description):
        super().__init__(coordinator)
        self._attr_name = description.name
        self._attr_extra_state_attributes = {
            "jackery_savings_entry": entry.entry_id,
            "jackery_savings_metric": description.key,
        }
        self._key = description.key
        self._attr_unique_id = f"{entry.entry_id}_{description.key}"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)}, name=INTEGRATION_NAME, manufacturer="Community")
        self._attr_native_unit_of_measurement = description.unit
        self._attr_device_class = description.device_class
        self._attr_state_class = description.state_class
        if description.unit == "EUR": self._attr_suggested_display_precision = 2
        else: self._attr_suggested_display_precision = 3
    @property
    def native_value(self):
        return self.coordinator.data.get(self._key)
