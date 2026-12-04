"""Estimate Dutch Tibber export rates from the all-in import price."""

from dataclasses import dataclass
from datetime import date

END_OF_SALDERING = date(2027, 1, 1)
VAT_FACTOR = 1.21
ENERGY_TAX_2026 = 0.1108
ENERGY_TAX_2027 = 0.1065
DEFAULT_SALE_FEE_2026 = 0.0248
DEFAULT_PURCHASE_FEE = 0.0180


@dataclass(frozen=True)
class ExportRate:
    value: float | None
    source: str


def tibber_export_rate(
    day: date,
    all_in: float,
    *,
    sale_fee: float,
    purchase_fee: float,
    energy_tax: float,
) -> ExportRate:
    """Return the provisional 2026 rate or the estimated 2027 EPEX price."""
    if day < END_OF_SALDERING:
        return ExportRate(all_in - sale_fee, "tibber_saldering")
    if day.year == 2027:
        return ExportRate((all_in - energy_tax - purchase_fee) / VAT_FACTOR, "tibber_beursprijs")
    return ExportRate(None, "geen_tarief")
