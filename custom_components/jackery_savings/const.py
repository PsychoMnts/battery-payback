"""Constants for the Jackery Savings Analyser integration."""
from datetime import timedelta

DOMAIN = "jackery_savings"
PLATFORMS = ["sensor", "binary_sensor"]
SCAN_INTERVAL = timedelta(minutes=5)
CONF_BATTERY_CHARGE = "battery_charge"
CONF_BATTERY_DISCHARGE = "battery_discharge"
CONF_SOLAR = "solar"
CONF_GRID_IMPORT = "grid_import"
CONF_GRID_EXPORT = "grid_export"
CONF_LOAD = "load"
CONF_PRICE = "price"
CONF_EXPORT_PRICE = "export_price"
CONF_ROUND_TRIP_EFFICIENCY = "round_trip_efficiency"
