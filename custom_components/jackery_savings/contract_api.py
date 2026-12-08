"""Administrative WebSocket commands for the contract tab."""

try:
    import probatio as vol
except ImportError:
    import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.util import dt as dt_util

from .const import DOMAIN


def async_register_contract_api(hass) -> None:
    websocket_api.async_register_command(hass, websocket_contracts)
    websocket_api.async_register_command(hass, websocket_edit_contract)


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/contracts",
    vol.Required("entry_id"): str,
})
@websocket_api.require_admin
def websocket_contracts(hass, connection, msg) -> None:
    coordinator = hass.data.get(DOMAIN, {}).get(msg["entry_id"])
    if coordinator is None:
        connection.send_error(msg["id"], "not_found", "Battery Payback is momenteel niet geladen.")
        return
    connection.send_result(msg["id"], coordinator.schedule.view(dt_util.now().date()))


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/contracts/edit",
    vol.Required("entry_id"): str,
    vol.Required("revision"): int,
    vol.Optional("contract"): dict,
    vol.Optional("delete_id"): str,
    vol.Optional("close_previous", default=False): bool,
})
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_edit_contract(hass, connection, msg) -> None:
    coordinator = hass.data.get(DOMAIN, {}).get(msg["entry_id"])
    if coordinator is None:
        connection.send_error(msg["id"], "not_found", "Battery Payback is momenteel niet geladen.")
        return
    today = dt_util.now().date()
    if ("contract" in msg) == ("delete_id" in msg):
        connection.send_error(msg["id"], "invalid_format", "Kies een contract om op te slaan of te verwijderen.")
        return
    try:
        await coordinator.schedule.async_edit(
            today, msg["revision"], msg.get("contract"), msg.get("delete_id"), msg["close_previous"],
        )
    except ValueError as err:
        connection.send_error(msg["id"], "invalid_contract", str(err))
        return
    connection.send_result(msg["id"], coordinator.schedule.view(today))
    await coordinator.async_request_refresh()
