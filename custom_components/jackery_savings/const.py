"""Constants for the Battery Payback integration."""
from datetime import timedelta

DOMAIN = "jackery_savings"
INTEGRATION_NAME = "Battery Payback"
PLATFORMS = ["sensor", "binary_sensor"]
SCAN_INTERVAL = timedelta(minutes=5)
CONF_BATTERY_CHARGE = "battery_charge"
CONF_BATTERY_DISCHARGE = "battery_discharge"
CONF_SOLAR = "solar"
CONF_GRID_IMPORT = "grid_import"
CONF_GRID_EXPORT = "grid_export"
CONF_PRICE = "price"
CONF_ENERGY_SUPPLIER = "energy_supplier"
CONF_EXPORT_PRICE = "export_price"
CONF_ROUND_TRIP_EFFICIENCY = "round_trip_efficiency"
CONF_PV_CHARGE = "pv_charge"
CONF_BATTERY_EXPORT = "battery_export"
CONF_SALE_FEE = "sale_fee_2026"
CONF_PURCHASE_FEE = "purchase_fee_2027"
CONF_ENERGY_TAX = "energy_tax_2027"
