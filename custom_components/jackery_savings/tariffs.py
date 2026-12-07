"""Supplier profiles for estimating export rates from the all-in import price."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date

from .const import CONF_ENERGY_TAX, CONF_PURCHASE_FEE, CONF_SALE_FEE

END_OF_SALDERING = date(2027, 1, 1)
VAT_FACTOR = 1.21
ENERGY_TAX_2026 = 0.1108
ENERGY_TAX_2027 = 0.1065
DEFAULT_SALE_FEE_2026 = 0.0248
DEFAULT_PURCHASE_FEE = 0.0180
DEFAULT_SUPPLIER = "tibber"


@dataclass(frozen=True)
class ExportRate:
    value: float | None
    source: str


@dataclass(frozen=True)
class SupplierProfile:
    name: str
    rate_defaults: Mapping[str, float]
    estimate_export_rate: Callable[[date, float, Mapping[str, float]], ExportRate]
    provisional_energy_tax_2026: float | None = None


def tibber_export_rate(
    day: date,
    all_in: float,
    rates: Mapping[str, float],
) -> ExportRate:
    """Return the provisional 2026 rate or the estimated 2027 EPEX price."""
    if day < END_OF_SALDERING:
        return ExportRate(all_in - rates[CONF_SALE_FEE], "tibber_saldering")
    if day.year == 2027:
        return ExportRate(
            (all_in - rates[CONF_ENERGY_TAX] - rates[CONF_PURCHASE_FEE]) / VAT_FACTOR,
            "tibber_beursprijs",
        )
    return ExportRate(None, "geen_tarief")


SUPPLIER_PROFILES = {
    "tibber": SupplierProfile(
        name="Tibber",
        rate_defaults={
            CONF_SALE_FEE: DEFAULT_SALE_FEE_2026,
            CONF_PURCHASE_FEE: DEFAULT_PURCHASE_FEE,
            CONF_ENERGY_TAX: ENERGY_TAX_2027,
        },
        estimate_export_rate=tibber_export_rate,
        provisional_energy_tax_2026=ENERGY_TAX_2026,
    ),
}
