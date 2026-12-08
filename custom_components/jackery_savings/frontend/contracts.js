const numbers = [
  "single_rate", "peak_rate", "off_peak_rate", "export_rate", "annual_supply_cost",
  "annual_grid_cost", "annual_tax_credit", "sale_fee_2026", "purchase_fee_2027", "energy_tax_2027",
];

const dateFormat = new Intl.DateTimeFormat("nl-NL", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function contractPeriod({ start, end, status }) {
  const format = (day) => dateFormat.format(new Date(day + "T12:00:00Z"));
  if (status === "draft") return "Zonder startdatum";
  if (start && end) return `${format(start)} t/m ${format(end)}`;
  if (start) return `Vanaf ${format(start)}`;
  if (end) return `T/m ${format(end)}`;
  return "Doorlopend";
}

function nextDay(day) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function button(label, action, className = "") {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  element.addEventListener("click", action);
  return element;
}

class BatteryPaybackContracts extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; color: var(--primary-text-color); }
        [hidden] { display: none !important; }
        section { background: var(--ha-card-background, var(--card-background-color)); border: 1px solid var(--divider-color);
          border-radius: var(--ha-card-border-radius, 14px); padding: 16px; }
        .header, .actions, .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .header, .row { justify-content: space-between; gap: 12px; }
        h2, h3, p { margin: 0; }
        h2 { font-size: 1.1rem; }
        h3 { font-size: 1rem; margin-block-end: 8px; }
        .hint, small { color: var(--secondary-text-color); font-size: .88rem; }
        #message { margin-block-start: 10px; }
        .error { color: var(--error-color, #b00020); }
        .row { border-top: 1px solid var(--divider-color); padding-block: 10px; }
        .row-copy strong { overflow-wrap: anywhere; }
        .row-copy { flex: 1 1 225px; min-width: 0; }
        .row-copy small { display: block; margin-block-start: 4px; }
        .group { margin-block-start: 18px; }
        summary { width: fit-content; cursor: pointer; color: var(--primary-color); }
        details > .group { margin-block-start: 10px; }
        button { border: 1px solid var(--divider-color); border-radius: 8px; color: inherit;
          background: var(--card-background-color); font: inherit; cursor: pointer; padding: 7px 12px; min-height: 36px; }
        button.primary { border-color: var(--primary-color); background: var(--primary-color); color: var(--text-primary-color, white); }
        button:disabled { opacity: .6; cursor: default; }
        :is(button,input,select,textarea,summary):focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
        form { margin-block-start: 16px; padding: 16px; border-radius: 10px; background: var(--secondary-background-color); }
        .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 12px; }
        fieldset { margin-inline: 0; min-inline-size: 0; padding: 12px; border: 1px solid var(--divider-color); border-radius: 8px; }
        label { display: grid; gap: 4px; font-size: .9rem; min-width: 0; }
        .wide { grid-column: 1 / -1; }
        .check { display: flex; align-items: center; gap: 8px; }
        input:not([type="checkbox"]), select, textarea { box-sizing: border-box; width: 100%; min-width: 0;
          padding: 7px 9px; min-height: 36px; border: 1px solid var(--divider-color); border-radius: 6px;
          color: inherit; background: var(--card-background-color); font: inherit; color-scheme: light dark; }
        textarea { resize: vertical; }
        .form-part { margin-block-start: 15px; }
        .form-part > summary { margin-block-end: 8px; }
        .form-actions { margin-block-start: 14px; }
        .form-actions > .hint { margin-block-end: 8px; }
        #error { margin-block-start: 10px; }
        @media (max-width: 480px) {
          section, form { padding: 12px; }
          .fields { grid-template-columns: minmax(0, 1fr); }
        }
      </style>
      <section aria-labelledby="title">
        <div class="header">
          <h2 id="title">Mijn contracten</h2>
          <div class="actions">
            <button type="button" id="reload" hidden>Vernieuwen</button>
            <button type="button" id="new" class="primary" disabled>Nieuw contract</button>
          </div>
        </div>
        <p id="message" class="hint" role="status">Contracten laden…</p>
        <div id="list"></div>
        <details id="archive" class="group" hidden>
          <summary id="archive-title">Verlopen contracten</summary>
          <div id="ended" class="group"></div>
        </details>
        <form id="editor" hidden aria-labelledby="editor-title">
          <h3 id="editor-title"></h3>
          <div class="fields">
            <label>Contractnaam<input name="name" maxlength="100" required placeholder="Bijv. Vast contract 2027"></label>
            <label>Type contract<select name="supplier"><option value="custom">Custom</option><option value="tibber">Tibber</option></select></label>
            <label>Startdatum<input name="start" type="date"><small id="start-help"></small></label>
            <label>Einddatum (inclusief)<input name="end" type="date"><small>Leeg laten voor een doorlopend contract.</small></label>
            <label id="close-label" class="wide check" hidden><input name="close_previous" type="checkbox"><span id="close-text"></span></label>
          </div>
          <fieldset id="custom-fields" class="fields form-part">
            <legend>Afname en teruglevering</legend>
            <label>Leverancier<input name="supplier_name" maxlength="100" placeholder="Optioneel"></label>
            <label>Afnametarief<select name="import_mode"><option value="single">Enkeltarief</option><option value="dual">Normaal en dal</option><option value="sensor">Prijssensor</option></select></label>
            <label data-mode="single">Enkeltarief · €/kWh<input name="single_rate" type="text" inputmode="decimal" placeholder="0,25"></label>
            <label data-mode="dual">Normaaltarief · €/kWh<input name="peak_rate" type="text" inputmode="decimal"></label>
            <label data-mode="dual">Daltarief · €/kWh<input name="off_peak_rate" type="text" inputmode="decimal"></label>
            <label data-mode="dual">Daltarief vanaf<input name="off_peak_start" type="time"></label>
            <label data-mode="dual">Daltarief tot<input name="off_peak_end" type="time"></label>
            <label data-mode="dual" class="check"><input name="off_peak_weekends" type="checkbox">Hele weekend daltarief</label>
            <label data-mode="sensor">All-in stroomprijssensor<input name="import_sensor" list="price-sensors" placeholder="sensor."></label>
            <label>Vaste terugleverprijs · €/kWh<input name="export_rate" type="text" inputmode="decimal" placeholder="Optioneel"></label>
            <label>Netto terugleverprijssensor<input name="export_sensor" list="price-sensors" placeholder="Optioneel"></label>
            <small class="wide">Vul afnametarieven inclusief btw en energiebelasting in. Een gekoppelde terugleverprijssensor heeft voorrang.</small>
          </fieldset>
          <fieldset id="tibber-fields" class="fields form-part" hidden>
            <legend>Tibber</legend>
            <label>All-in Tibber-stroomprijssensor<input name="price" list="price-sensors" placeholder="sensor."></label>
            <label>Eigen netto terugleverprijssensor<input name="export_price" list="price-sensors" placeholder="Optioneel"></label>
            <label>Verkoopvergoeding 2026 · €/kWh<input name="sale_fee_2026" type="text" inputmode="decimal"></label>
            <label>Inkoopvergoeding 2027 · €/kWh<input name="purchase_fee_2027" type="text" inputmode="decimal"></label>
            <label>Energiebelasting 2027 · €/kWh<input name="energy_tax_2027" type="text" inputmode="decimal"></label>
          </fieldset>
          <details id="custom-extra" class="form-part">
            <summary>Vaste kosten en terugleverstaffels</summary>
            <div class="fields">
              <label>Vaste leveringskosten · €/jaar<input name="annual_supply_cost" type="text" inputmode="decimal"></label>
              <label>Netbeheerkosten · €/jaar<input name="annual_grid_cost" type="text" inputmode="decimal"></label>
              <label>Vermindering energiebelasting · €/jaar<input name="annual_tax_credit" type="text" inputmode="decimal"></label>
              <label class="wide">Terugleverstaffels<textarea name="export_brackets" rows="4" maxlength="4000" placeholder="5 0&#10;1000 40,00&#10;* 120,00"></textarea><small>Eén regel per staffel. Voer de bovengrens in kWh en het jaarbedrag inclusief btw in, met een spatie ertussen. Gebruik * als laatste bovengrens.</small></label>
            </div>
          </details>
          <datalist id="price-sensors"></datalist>
          <p id="error" class="error" role="alert" hidden></p>
          <div class="form-actions">
            <p class="hint">Wijzigingen gelden voor nieuwe metingen. Opgeslagen bedragen blijven bewaard.</p>
            <div class="actions">
              <button id="save" class="primary" type="submit">Opslaan</button>
              <button id="cancel" type="button">Annuleren</button>
            </div>
          </div>
        </form>
      </section>
    `;
    this.form = this.node("editor");
    this.node("new").addEventListener("click", () => this.open());
    this.node("reload").addEventListener("click", () => this.load());
    this.node("cancel").addEventListener("click", () => this.close());
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.save();
    });
    this.form.addEventListener("change", (event) => {
      if (["supplier", "import_mode", "start"].includes(event.target.name)) this.refreshForm();
    });
  }

  node(id) { return this.shadowRoot.getElementById(id); }

  field(name) { return this.form.querySelector(`[name="${CSS.escape(name)}"]`); }

  update(hass, entryId, marker) {
    this.hass = hass;
    this.hidden = !hass.user?.is_admin;
    if (this.hidden) return;
    if (this.entryId !== entryId) {
      this.entryId = entryId;
      this.data = null;
      this.marker = null;
      this.close(false);
    }
    if (this.marker !== marker) {
      this.marker = marker;
      this.load();
    }
  }

  async load() {
    if (this.saving) return;
    const entryId = this.entryId;
    const token = this.request = Symbol();
    try {
      const data = await this.hass.callWS({ type: "jackery_savings/contracts", entry_id: entryId });
      if (this.request !== token) return;
      this.data = data;
      this.node("reload").hidden = true;
      this.renderList();
    } catch (error) {
      if (this.request !== token) return;
      this.node("reload").hidden = false;
      this.message(error.message || "De contracten konden niet worden geladen.", true);
    }
  }

  message(text, error = false) {
    const node = this.node("message");
    node.textContent = text;
    node.classList.toggle("error", error);
    node.hidden = !text;
  }

  renderList() {
    const { contracts } = this.data;
    const list = this.node("list");
    const ended = this.node("ended");
    list.replaceChildren();
    ended.replaceChildren();
    this.node("new").disabled = false;
    const active = contracts.find((row) => row.status === "active");
    const next = contracts.filter((row) => row.status === "planned").sort((a, b) => a.start.localeCompare(b.start));
    const drafts = contracts.filter((row) => row.status === "draft");
    const archive = contracts.filter((row) => row.status === "ended").sort((a, b) => b.end.localeCompare(a.end));
    const lines = active ? "" : "Er is vandaag geen actief contract. Meterstanden blijven beschikbaar.";
    this.message(lines);

    for (const [label, rows] of [["Actief contract", active ? [active] : []], ["Geplande contracten", next], ["Concepten", drafts]]) {
      if (!rows.length) continue;
      const group = document.createElement("div");
      const heading = document.createElement("h3");
      group.className = "group";
      heading.textContent = label;
      group.append(heading, ...rows.map((row) => this.renderRow(row)));
      list.append(group);
    }
    this.node("archive").hidden = !archive.length;
    this.node("archive-title").textContent = `Verlopen contracten (${archive.length})`;
    ended.append(...archive.map((row) => this.renderRow(row)));
  }

  renderRow(row) {
    const line = document.createElement("div");
    const copy = document.createElement("div");
    const name = document.createElement("strong");
    const period = document.createElement("small");
    const actions = document.createElement("div");
    line.className = "row";
    copy.className = "row-copy";
    actions.className = "actions";
    name.textContent = row.name;
    const supplier = row.supplier === "tibber" ? "Tibber" : row.tariffs.supplier_name || "Custom";
    period.textContent = `${contractPeriod(row)} · ${supplier}`;
    copy.append(name, period);
    const edit = button(row.status === "ended" ? "Bekijken" : "Bewerken", () => this.open(row));
    edit.setAttribute("aria-label", `${edit.textContent}: ${row.name}`);
    actions.append(edit);
    if (row.status === "active") actions.append(button("Opvolger plannen", () => this.open(null, row)));
    if (row.status === "planned" || row.status === "draft") {
      const remove = button("Verwijderen", () => this.confirmRemove(row, actions));
      remove.setAttribute("aria-label", `Verwijder ${row.name}`);
      actions.append(remove);
    }
    line.append(copy, actions);
    return line;
  }

  open(record = null, predecessor = null) {
    if (!this.data || this.saving) return;
    this.record = record;
    this.editRevision = this.data.revision;
    this.invoker = this.shadowRoot.activeElement;
    const archived = record?.status === "ended";
    this.form.reset();
    // Home Assistant's scoped custom-element polyfill can expose a non-iterable form.elements.
    for (const control of this.form.querySelectorAll("input, select, textarea")) {
      control.disabled = archived;
    }
    this.node("cancel").textContent = archived ? "Sluiten" : "Annuleren";
    this.node("save").hidden = archived;
    this.node("save").disabled = archived;
    this.node("editor-title").textContent = archived ? record.name
      : record ? "Contract bewerken" : predecessor ? "Opvolger plannen" : "Nieuw contract";
    const start = record?.start ?? (predecessor ? nextDay(predecessor.end || this.data.today) : "");
    const tariffs = {
      ...this.data.tibber_defaults, import_mode: "single", off_peak_start: "23:00",
      off_peak_end: "07:00", off_peak_weekends: true, ...record?.tariffs,
    };
    for (const [key, value] of Object.entries({
      ...tariffs, name: record?.name, start, end: record?.end, supplier: record?.supplier ?? "custom",
    })) {
      const field = this.field(key);
      if (!field) continue;
      if (field.type === "checkbox") field.checked = Boolean(value);
      else field.value = value ?? "";
    }
    this.field("close_previous").checked = Boolean(predecessor);
    this.node("start-help").textContent = record?.id === "legacy"
      ? "Optioneel voor je bestaande contract."
      : "Leeg laten om op te slaan als concept.";
    this.node("custom-extra").open = archived && ["export_brackets", "annual_supply_cost", "annual_grid_cost", "annual_tax_credit"]
      .some((key) => tariffs[key] != null && tariffs[key] !== "");
    const options = Object.entries(this.hass.states).filter(([id, state]) => {
      const unit = state.attributes?.unit_of_measurement;
      return id.startsWith("sensor.") && typeof unit === "string" &&
        ["eur/kwh", "€/kwh", "eur/mwh"].includes(unit.toLowerCase().replaceAll(" ", ""));
    }).map(([id, state]) => {
      const option = document.createElement("option");
      option.value = id;
      option.label = state.attributes.friendly_name ?? id;
      return option;
    });
    this.node("price-sensors").replaceChildren(...options);
    this.form.hidden = false;
    this.node("error").hidden = true;
    this.refreshForm();
    this.form.scrollIntoView({ block: "nearest" });
    (archived ? this.node("cancel") : this.field("name")).focus();
  }

  refreshForm() {
    const custom = this.field("supplier").value === "custom";
    const mode = this.field("import_mode").value;
    const start = this.field("start").value;
    const previous = start && start >= this.data.today && this.data.contracts.find((row) =>
      row.id !== this.record?.id && row.status !== "draft" &&
      (!row.start || row.start < start) && (!row.end || row.end >= start),
    );
    this.node("close-label").hidden = !previous;
    if (previous) this.node("close-text").textContent = `Laat ‘${previous.name}’ eindigen op de dag vóór de startdatum.`;
    this.field("end").min = start;
    this.node("tibber-fields").hidden = custom;
    this.node("custom-fields").hidden = !custom;
    this.node("custom-extra").hidden = !custom;
    for (const item of this.shadowRoot.querySelectorAll("[data-mode]")) item.hidden = item.dataset.mode !== mode;
    this.node("save").textContent = start || this.record?.id === "legacy" ? "Contract opslaan" : "Concept opslaan";
  }

  close(restoreFocus = true) {
    this.form.hidden = true;
    this.record = null;
    if (restoreFocus) (this.invoker?.isConnected ? this.invoker : this.node("new")).focus();
  }

  async save() {
    if (this.saving) return;
    const field = (name) => this.field(name).value.trim();
    const supplier = field("supplier");
    const custom = supplier === "custom";
    const keys = custom ? [
      "supplier_name", "import_mode", "off_peak_start", "off_peak_end", "import_sensor", "export_sensor", "export_brackets",
    ] : ["price", "export_price"];
    const tariffs = Object.fromEntries(keys.map((key) => [key, field(key)]));
    if (custom) tariffs.off_peak_weekends = this.field("off_peak_weekends").checked;
    for (const key of custom ? numbers.slice(0, -3) : numbers.slice(-3)) {
      if (!field(key)) continue;
      const value = Number(field(key).replace(",", "."));
      if (!Number.isFinite(value)) {
        this.formError("Vul een geldig bedrag in.");
        return;
      }
      tariffs[key] = value;
    }
    const contract = { id: this.record?.id ?? null, name: field("name"), start: field("start"), end: field("end"), supplier, tariffs };
    this.node("error").hidden = true;
    await this.change({
      contract, revision: this.editRevision,
      close_previous: !this.node("close-label").hidden && this.field("close_previous").checked,
    }, "Contract opgeslagen.");
  }

  confirmRemove(row, actions) {
    const text = document.createElement("span");
    text.textContent = "Contract verwijderen?";
    const yes = button("Verwijder", () => this.change({
      delete_id: row.id, revision: this.data.revision,
    }, "Contract verwijderd."));
    actions.replaceChildren(text, yes, button("Annuleren", () => this.renderList()));
    yes.focus();
  }

  formError(message) {
    const error = this.node("error");
    error.textContent = message;
    error.hidden = false;
  }

  async change(data, success) {
    if (this.saving) return;
    this.saving = true;
    this.node("save").disabled = true;
    this.request = Symbol();
    try {
      this.data = await this.hass.callWS({ type: "jackery_savings/contracts/edit", entry_id: this.entryId, ...data });
      this.renderList();
      this.message(success);
      if (!this.form.hidden) this.close();
    } catch (error) {
      const message = error.message || "De wijziging kon niet worden opgeslagen.";
      this.node("reload").hidden = false;
      if (data.contract) this.formError(message);
      else this.message(message, true);
    } finally {
      this.saving = false;
      this.node("save").disabled = false;
    }
  }
}

if (!customElements.get("battery-payback-contracts")) {
  customElements.define("battery-payback-contracts", BatteryPaybackContracts);
}
