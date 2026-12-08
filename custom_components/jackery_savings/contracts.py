"""Contract schedule and durable storage for a Battery Payback installation."""

from asyncio import Lock
from datetime import date, timedelta
from math import isfinite
import re
from uuid import uuid4

from homeassistant.helpers.storage import Store

from .const import CONF_ENERGY_SUPPLIER, CONF_EXPORT_PRICE, CONF_PRICE
from .custom_contract import CONF_CUSTOM_CONTRACT, CUSTOM_SUPPLIER, annual_export_brackets
from .tariffs import DEFAULT_SUPPLIER, SUPPLIER_PROFILES

LEGACY_ID = "legacy"
CUSTOM_RATES = ("single_rate", "peak_rate", "off_peak_rate", "export_rate")
CUSTOM_ANNUAL_COSTS = ("annual_supply_cost", "annual_grid_cost", "annual_tax_credit")
TIBBER_RATES = SUPPLIER_PROFILES[DEFAULT_SUPPLIER].rate_defaults
IMPORT_MODES = {"single": ("single_rate",), "dual": ("peak_rate", "off_peak_rate"), "sensor": ("import_sensor",)}


def legacy_contract(config: dict) -> dict | None:
    """Represent the saved single contract without changing or copying its history."""
    supplier = config.get(CONF_ENERGY_SUPPLIER, DEFAULT_SUPPLIER)
    if supplier == CUSTOM_SUPPLIER and (tariffs := config.get(CONF_CUSTOM_CONTRACT)):
        name = tariffs.get("supplier_name", "").strip() or "Eigen contract"
    elif supplier in SUPPLIER_PROFILES and config.get(CONF_PRICE):
        name = SUPPLIER_PROFILES[supplier].name
        tariffs = tibber_defaults(config)
    else:
        return None

    return {"id": LEGACY_ID, "supplier": supplier, "name": name, "start": None, "end": None, "tariffs": tariffs}


def tibber_defaults(config: dict) -> dict:
    return {
        CONF_PRICE: config.get(CONF_PRICE),
        CONF_EXPORT_PRICE: config.get(CONF_EXPORT_PRICE),
        **{key: config.get(key, default) for key, default in TIBBER_RATES.items()},
    }


def _dates(contract: dict) -> tuple[date, date] | None:
    start, end = contract["start"], contract["end"]
    if start is None and contract["id"] != LEGACY_ID:
        return None
    return (date.fromisoformat(start) if start else date.min, date.fromisoformat(end) if end else date.max)


def contract_status(contract: dict, today: date) -> str:
    period = _dates(contract)
    if period is None:
        return "draft"
    if today < period[0]:
        return "planned"
    if today > period[1]:
        return "ended"
    return "active"


def _date_field(value) -> str | None:
    if value in ("", None):
        return None
    try:
        if isinstance(value, str) and date.fromisoformat(value).isoformat() == value:
            return value
    except ValueError:
        pass
    raise ValueError("Vul een geldige start- of einddatum in.")


def _price_sensor(tariffs: dict, key: str) -> str | None:
    value = tariffs.get(key)
    if value in ("", None):
        return None
    if isinstance(value, str) and re.fullmatch(r"sensor\.[a-z0-9_]+", value):
        return value
    raise ValueError("Kies een geldige prijssensor.")


def _amounts(tariffs: dict, keys, *, tibber: bool = False) -> dict:
    amounts = {}
    for key in keys:
        value = tariffs.get(key)
        if value is None:
            continue
        if type(value) not in (int, float) or not isfinite(value):
            raise ValueError("Vul een geldig bedrag in.")
        if tibber and not 0 <= value <= 1:
            raise ValueError("Een Tibber-tariefcomponent moet tussen € 0 en € 1 per kWh liggen.")
        amounts[key] = value
    return amounts


def _validate_contract(data: dict, contract_id: str) -> dict:
    name = data.get("name")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        raise ValueError("Geef het contract een naam van maximaal 100 tekens.")
    start, end = _date_field(data.get("start")), _date_field(data.get("end"))
    if end and ((start and end < start) or (not start and contract_id != LEGACY_ID)):
        raise ValueError("De einddatum kan alleen op of na de startdatum vallen.")
    supplier = data.get("supplier")
    tariffs = data.get("tariffs")
    if not isinstance(tariffs, dict):
        raise ValueError("Vul de tarieven van het contract in.")

    scheduled = start is not None or contract_id == LEGACY_ID
    if supplier == DEFAULT_SUPPLIER:
        validated = {
            **TIBBER_RATES, **_amounts(tariffs, TIBBER_RATES, tibber=True),
            CONF_PRICE: _price_sensor(tariffs, CONF_PRICE), CONF_EXPORT_PRICE: _price_sensor(tariffs, CONF_EXPORT_PRICE),
        }
        if scheduled and not validated[CONF_PRICE]:
            raise ValueError("Kies de Tibber-stroomprijssensor.")
    elif supplier == CUSTOM_SUPPLIER:
        mode = tariffs.get("import_mode")
        if not isinstance(mode, str) or mode not in IMPORT_MODES:
            raise ValueError("Kies een type afnametarief.")
        validated = {
            "import_mode": mode, **_amounts(tariffs, (*CUSTOM_RATES, *CUSTOM_ANNUAL_COSTS)),
            "import_sensor": _price_sensor(tariffs, "import_sensor"), "export_sensor": _price_sensor(tariffs, "export_sensor"),
        }
        if scheduled and any(validated.get(key) is None for key in IMPORT_MODES[mode]):
            raise ValueError("Vul de afnameprijs in of kies de sensor voor dit tarieftype.")
        start_time = tariffs.get("off_peak_start") or "23:00"
        end_time = tariffs.get("off_peak_end") or "07:00"
        if mode == "dual" and (
            any(not isinstance(clock, str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", clock)
                for clock in (start_time, end_time))
            or start_time == end_time
        ):
            raise ValueError("Kies twee verschillende, geldige tijden voor het daltarief.")
        validated.update(
            off_peak_start=start_time, off_peak_end=end_time, off_peak_weekends=tariffs.get("off_peak_weekends") is True,
        )
        brackets = tariffs.get("export_brackets", "")
        try:
            if not isinstance(brackets, str) or len(brackets) > 4000:
                raise ValueError
            annual_export_brackets(brackets)
        except ValueError:
            raise ValueError("Vul oplopende terugleverstaffels in en sluit af met een * en het laatste jaarbedrag.") from None
        validated["export_brackets"] = brackets
        supplier_name = tariffs.get("supplier_name", "")
        if not isinstance(supplier_name, str) or len(supplier_name) > 100:
            raise ValueError("Vul een leveranciersnaam van maximaal 100 tekens in.")
        validated["supplier_name"] = supplier_name.strip()
    else:
        raise ValueError("Kies Tibber of Custom voor dit contract.")

    return {"id": contract_id, "supplier": supplier, "name": name.strip(), "start": start, "end": end, "tariffs": validated}


class ContractSchedule:
    def __init__(self, hass, entry_id: str, config: dict) -> None:
        self.store = Store(hass, 1, f"{entry_id}_contracts")
        self.lock = Lock()
        self.loaded = False
        self.revision = 0
        legacy = legacy_contract(config)
        self.contracts = [legacy] if legacy is not None else []
        self.defaults = tibber_defaults(config)

    async def async_load(self) -> None:
        async with self.lock:
            if self.loaded:
                return
            data = await self.store.async_load()
            if data is not None:
                self.revision = data["revision"]
                self.contracts = data["contracts"]
            self.loaded = True

    async def async_configure(self, config: dict) -> None:
        async with self.lock:
            self.defaults = tibber_defaults(config)
            if self.revision == 0:
                legacy = legacy_contract(config)
                self.contracts = [legacy] if legacy is not None else []

    def active(self, today: date) -> dict | None:
        return next((row for row in self.contracts if contract_status(row, today) == "active"), None)

    def view(self, today: date) -> dict:
        return {
            "revision": self.revision, "today": today.isoformat(), "tibber_defaults": self.defaults,
            "contracts": [{**row, "status": contract_status(row, today)} for row in self.contracts],
        }

    async def async_edit(self, today: date, revision: int, data: dict | None, delete_id: str | None,
                         close_previous: bool) -> None:
        async with self.lock:
            if self.revision != revision:
                raise ValueError("De contractlijst is intussen gewijzigd. Vernieuw de lijst en open het contract opnieuw.")
            contracts = self.contracts.copy()
            if delete_id is not None:
                existing = next((row for row in contracts if row["id"] == delete_id), None)
                if existing is None or contract_status(existing, today) not in ("draft", "planned"):
                    raise ValueError("Je kunt alleen een concept of gepland contract verwijderen.")
                contracts.remove(existing)
            else:
                contract_id = data.get("id")
                existing = next((row for row in contracts if row["id"] == contract_id), None)
                if contract_id is not None and existing is None:
                    raise ValueError("Dit contract staat niet meer in de lijst.")
                if existing and contract_status(existing, today) == "ended":
                    raise ValueError("Een verlopen contract staat in het archief.")
                row = _validate_contract(data, contract_id or uuid4().hex)
                period = _dates(row)
                if existing and contract_status(existing, today) == "active" and (period is None or period[0] > today):
                    raise ValueError("De startdatum van een actief contract kan niet in de toekomst liggen of leeg worden gemaakt.")
                contracts = [item for item in contracts if item["id"] != row["id"]]
                if period is not None:
                    start, end = period
                    for index, other in enumerate(contracts):
                        other_period = _dates(other)
                        if other_period is None or other_period[1] < start or end < other_period[0]:
                            continue
                        if close_previous and today <= start and other_period[0] < start:
                            contracts[index] = {**other, "end": (start - timedelta(days=1)).isoformat()}
                        else:
                            raise ValueError(f"Deze periode overlapt met ‘{other['name']}’. Pas de datums aan.")
                contracts.append(row)
            revision = self.revision + 1
            await self.store.async_save({"revision": revision, "contracts": contracts})
            self.contracts, self.revision = contracts, revision
