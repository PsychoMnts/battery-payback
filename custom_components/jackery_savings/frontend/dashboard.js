const money = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
const energy = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 4, minimumFractionDigits: 2 });

const percent = new Intl.NumberFormat("nl-NL", { style: "percent", maximumFractionDigits: 1 });
const exportSources = {
  tibber_saldering: "Tibber-voorschot 2026",
  tibber_beursprijs: "Tibber-beursprijs · schatting",
  sensor: "Eigen terugleverprijssensor",
  geen_tarief: "Tarief ontbreekt",
};
const periods = { day: "Dag", month: "Maand", year: "Jaar", all: "Sinds begin meting" };
const chartTitles = { day: "Per uur", month: "Per dag", year: "Per maand", all: "Per maand · laatste 24 maanden" };

function chartLabel(key, period, timeZone) {
  if (period === "day") {
    return new Date(key).toLocaleTimeString("nl-NL", {
      hour: "2-digit", minute: "2-digit", timeZone,
    });
  }
  if (period === "month") return key.slice(-2);
  return new Date(key + "-01T12:00:00Z").toLocaleDateString("nl-NL", {
    month: "short", year: period === "all" ? "2-digit" : undefined, timeZone: "UTC",
  });
}

function displayDate(value, options, timeZone) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime())
    ? date.toLocaleString("nl-NL", { ...options, timeZone })
    : "—";
}

const groups = [
  {
    title: "Accu",
    icon: "mdi:battery-charging",
    accent: "battery",
    rows: [
      ["battery_net_savings", "Netto accuresultaat · schatting", "money"],
      ["battery_charge_cost", "Laadkosten", "money"],
      ["battery_discharge_value", "Waarde van ontladen", "money"],
      ["battery_charge_kwh", "Geladen", "energy"],
      ["battery_discharge_kwh", "Ontladen", "energy"],
      ["estimated_battery_loss_kwh", "Conversieverlies · model", "energy"],
      ["charge_discharge_gap_kwh", "Laad-ontlaadverschil · inclusief wijziging laadniveau", "energy"],
    ],
  },
  {
    title: "Zonnepanelen",
    icon: "mdi:solar-power",
    accent: "solar",
    rows: [
      ["solar_savings", "Waarde zonnepanelen · schatting", "money", ["solar", "grid_export"]],
      ["solar_generation_kwh", "Opgewekt", "energy", ["solar"]],
      ["solar_direct_kwh", "Direct zelf gebruikt · schatting", "energy", ["solar", "grid_export"]],
      ["solar_export_value", "Waarde van teruglevering · schatting", "money", ["grid_export"]],
    ],
  },
  {
    title: "Net en Tibber",
    icon: "mdi:transmission-tower",
    accent: "grid",
    rows: [
      ["grid_import_kwh", "Afgenomen van het net", "energy"],
      ["grid_export_kwh", "Teruggeleverd aan het net", "energy", ["grid_export"]],
    ],
  },
];

function metricRow([key, label], featured) {
  return `<button type="button" class="metric ${featured ? "featured" : ""}" data-metric="${key}" disabled>
    <span>${label}</span><strong>—</strong>
  </button>`;
}

class JackerySavingsPanel extends HTMLElement {
  constructor() {
    super();
    this._period = "month";
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          height: 100%;
          overflow: auto;
          color: var(--primary-text-color);
          background: var(--primary-background-color);
          font-family: var(--ha-font-family-body, system-ui, sans-serif);
        }
        header {
          position: sticky;
          top: 0;
          z-index: 1;
          display: flex;
          align-items: center;
          gap: 8px;
          min-height: 56px;
          padding-inline: 16px;
          color: var(--app-header-text-color, var(--primary-text-color));
          background: var(--app-header-background-color, var(--card-background-color));
        }
        h1, h2, p { margin: 0; }
        h1 { font-size: 1.25rem; font-weight: 600; }
        main { max-width: 1080px; margin: auto; padding: 20px clamp(12px, 3vw, 32px) 36px; }
        .intro { margin-block-end: 18px; color: var(--secondary-text-color); }
        .periods { display: flex; flex-wrap: wrap; gap: 8px; margin-block-end: 12px; }
        .periods button {
          padding: 8px 14px; border: 1px solid var(--divider-color);
          border-radius: 999px; background: var(--card-background-color);
          color: var(--primary-text-color); font: inherit; cursor: pointer;
        }
        .periods button[aria-pressed="true"] {
          border-color: var(--primary-color); background: var(--primary-color); color: var(--text-primary-color, white);
        }
        .period-label { font-weight: 600; margin-block-end: 6px; }
        .period-note { color: var(--secondary-text-color); margin-block-end: 16px; font-size: .9rem; }
        .chart { margin-block: 16px; padding: 16px; }
        .chart h2 { padding: 0; margin-block-end: 8px; }
        .legend { display: flex; flex-wrap: wrap; gap: 14px; margin-block-end: 12px; font-size: .875rem; }
        .legend span::before { content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-inline-end: 6px; background: var(--series-color); }
        .series-battery { --series-color: var(--primary-color, #1976d2); }
        .series-solar { --series-color: var(--warning-color, #bd7900); }
        .chart-scroll { overflow-x: auto; }
        .chart-scale { display: flex; justify-content: space-between; font-size: .8rem; color: var(--secondary-text-color); }
        .bars {
          position: relative; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(32px, 1fr);
          height: 142px; padding-block-end: 26px; border-block-start: 1px solid var(--divider-color);
        }
        .bars::before {
          content: ""; position: absolute; top: var(--zero); inset-inline: 0;
          height: 1px; background: var(--secondary-text-color);
        }
        .point { position: relative; min-width: 0; }
        .point:focus-visible { outline: 2px solid var(--primary-color); }
        .bar { position: absolute; background: var(--series-color); width: 29%; border-radius: 2px; }
        .bar.series-battery { inset-inline-start: 16%; }
        .bar.series-solar { inset-inline-start: 53%; }
        .tick { position: absolute; top: 100%; width: 100%; text-align: center; padding-top: 5px; font-size: .72rem; white-space: nowrap; }
        .chart-value { min-height: 1.25em; font-size: .875rem; color: var(--secondary-text-color); }
        .chart-empty[hidden], .chart-scroll[hidden] { display: none; }
        .dashboard-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
        @media (max-width: 760px) { .dashboard-grid { grid-template-columns: 1fr; } }
        section {
          overflow: hidden;
          border: 1px solid var(--divider-color);
          border-radius: var(--ha-card-border-radius, 14px);
          background: var(--ha-card-background, var(--card-background-color));
        }
        h2 { display: flex; align-items: center; gap: 10px; padding: 16px; font-size: 1.1rem; }
        .battery { --section-accent: var(--primary-color, #1976d2); }
        .solar { --section-accent: var(--warning-color, #bd7900); }
        .dashboard-grid > section:not(.battery):not(.solar) { --section-accent: var(--primary-color, #1976d2); }
        h2 ha-icon { color: var(--section-accent); }
        .metric, .info {
          box-sizing: border-box;
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
          width: 100%;
          padding: 11px 16px;
          border: 0;
          border-top: 1px solid var(--divider-color);
          background: transparent;
          color: inherit;
          font: inherit;
          text-align: start;
        }
        .metric:not(:disabled) { cursor: pointer; }
        .metric:not(:disabled):hover { background: var(--secondary-background-color); }
        .metric:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -3px; }
        .metric:disabled strong { color: var(--secondary-text-color); }
        .featured { flex-direction: column; gap: 5px; background: var(--secondary-background-color); }
        .featured strong { font-size: clamp(1.7rem, 5vw, 2.4rem); }
        strong { text-align: end; font-variant-numeric: tabular-nums; }
        .metric:not(.featured) strong { white-space: nowrap; }
        .note { padding: 12px 16px; color: var(--secondary-text-color); font-size: .9rem; }
        .note[hidden] { display: none; }
      </style>
      <header><ha-menu-button></ha-menu-button><h1>Jackery Analyser</h1></header>
      <main>
        <div class="periods" role="group" aria-label="Meetperiode">
          ${Object.entries(periods).map(([key, label]) => `<button type="button" data-period="${key}" aria-pressed="${key === this._period}">${label}</button>`).join("")}
        </div>
        <p class="period-label" id="period-label"></p>
        <p class="period-note" id="period-note"></p>
        <div class="dashboard-grid">
          ${groups.map(({ title, icon, accent, rows }) => `
            <section class="${accent}" aria-label="${title}">
              <h2><ha-icon icon="${icon}" aria-hidden="true"></ha-icon>${title}</h2>
              ${rows.map((row, i) => metricRow(row, i === 0 && accent !== "grid")).join("")}
              ${accent === "battery" ? `
                <div class="info"><span>RTE uit metingen</span><strong id="measured-rte">—</strong></div>
                <div class="info"><span>Ingesteld modelrendement</span><strong id="model-rte">—</strong></div>
                <p class="note">RTE uit metingen is ontladen kWh gedeeld door geladen kWh. Een ander laadniveau aan het eind van de periode kan dit percentage vertekenen.</p>
              ` : ""}
              ${accent === "grid" ? `
                <div class="info"><span>Inkoopprijs nu</span><strong id="import-price">—</strong></div>
                <div class="info"><span>Terugleverprijs nu</span><strong id="export-price">—</strong></div>
                <div class="info"><span>Bron terugleverprijs</span><strong id="export-source">—</strong></div>
                <p class="note" id="export-note" hidden></p>
              ` : ""}
              ${accent === "solar" ? '<p class="note" id="solar-note" hidden></p>' : ""}
            </section>
          `).join("")}
          <section aria-label="Meetkwaliteit">
            <h2><ha-icon icon="mdi:clipboard-pulse-outline" aria-hidden="true"></ha-icon>Meetkwaliteit</h2>
            <div class="info"><span>Verplichte meetinput</span><strong id="health">—</strong></div>
            <div class="info"><span>Laatste meting</span><strong id="last-measurement">—</strong></div>
            <p class="note">De eurobedragen zijn schattingen. De berekening gebruikt meetintervallen, geen Tibber-jaarafrekening.</p>
          </section>
        </div>
        <section class="chart" aria-labelledby="chart-title">
          <h2 id="chart-title">Besparing</h2>
          <div class="legend"><span class="series-battery">Netto accu</span><span class="series-solar">Zonnepanelen</span></div>
          <p class="chart-empty" id="chart-empty">Nog geen meetpunten voor deze periode.</p>
          <div class="chart-scroll" id="chart-scroll" hidden>
            <div class="chart-scale"><span id="chart-range"></span></div>
            <div class="bars" id="bars"></div>
          </div>
          <p class="chart-value" id="chart-value" aria-live="polite"></p>
        </section>
      </main>`;
    this._metrics = groups.flatMap(({ rows }) => rows).map(([key, , unit, inputs]) => ({
      key, unit, inputs,
      button: this.shadowRoot.querySelector(`[data-metric="${key}"]`),
    }));
    this.shadowRoot.addEventListener("click", (event) => {
      const period = event.target.closest("button[data-period]")?.dataset.period;
      if (period && period !== this._period) {
        this._period = period;
        this._update();
      }
      const entityId = event.target.closest("button[data-entity]")?.dataset.entity;
      if (entityId) {
        this.dispatchEvent(new CustomEvent("hass-more-info", {
          detail: { entityId },
          bubbles: true,
          composed: true,
        }));
      }
    });
  }

  set hass(hass) {
    this._hass = hass;
    this.shadowRoot.querySelector("ha-menu-button").hass = hass;
    this._update();
  }

  set narrow(narrow) {
    this.shadowRoot.querySelector("ha-menu-button").narrow = narrow;
  }

  set panel(panel) {
    this._entryId = panel?.config?.entry_id;
    this._update();
  }

  _update() {
    if (!this._hass || !this._entryId) return;

    const states = new Map();
    for (const state of Object.values(this._hass.states)) {
      if (state.attributes.jackery_savings_entry === this._entryId) {
        states.set(state.attributes.jackery_savings_metric, state);
      }
    }
    const health = states.get("input_health");
    const attrs = health?.attributes ?? {};
    const configured = attrs.inputs_configured ?? {};
    const available = attrs.inputs_available ?? {};

    const period = this._period;
    const dashboard = attrs.dashboard_periods;
    const timeZone = this._hass.config?.time_zone;
    const totals = dashboard?.totals?.[period] ?? {};
    const allTime = period === "all";
    const online = health?.state === "on";
    const show = (id, value) => { this.shadowRoot.getElementById(id).textContent = value; };
    for (const button of this.shadowRoot.querySelectorAll("[data-period]")) {
      button.setAttribute("aria-pressed", String(button.dataset.period === period));
    }
    const dateOptions = {
      day: { dateStyle: "long" },
      month: { month: "long", year: "numeric" },
      year: { year: "numeric" },
    };
    show("period-label", allTime ? periods.all : displayDate(attrs.last_measurement, dateOptions[period], timeZone));
    const started = dashboard?.started_at;
    show("period-note", allTime
      ? "Totalen sinds de start. Selecteer een waarde om de geschiedenis te openen."
      : started ? `Periodehistorie beschikbaar vanaf ${displayDate(started, { dateStyle: "short" }, timeZone)}.`
        : "De periodehistorie verschijnt zodra er nieuwe metingen zijn.");

    const read = (key) => {
      if (!allTime) return totals[key];
      const raw = states.get(key)?.state;
      return raw ? Number(raw) : NaN;
    };
    const charge = read("battery_charge_kwh");
    const discharge = read("battery_discharge_kwh");
    const efficiency = attrs.round_trip_efficiency;
    const derived = {
      battery_net_savings: totals.battery_discharge_value - totals.battery_charge_cost,
      charge_discharge_gap_kwh: charge - discharge,
      estimated_battery_loss_kwh: efficiency > 0 ? discharge / efficiency - discharge : NaN,
    };
    for (const { key, unit, inputs = [], button } of this._metrics) {
      const state = states.get(key);
      const number = allTime ? read(key) : (derived[key] ?? read(key));
      const ready = online && Number.isFinite(number) &&
        inputs.every((input) => available[input] === true);
      const value = ready ? (unit === "money" ? money.format(number) : `${energy.format(number)} kWh`) : "—";
      button.lastElementChild.textContent = value;
      button.disabled = !ready || !allTime || !state;
      if (!button.disabled) button.dataset.entity = state.entity_id;
      else delete button.dataset.entity;
    }
    show("measured-rte", online && charge > 0 && Number.isFinite(discharge) ? percent.format(discharge / charge) : "—");
    show("model-rte", Number.isFinite(efficiency) ? percent.format(efficiency) : "—");
    const showSolar = Boolean(configured.solar && configured.grid_export);
    this._renderChart(period, dashboard?.series?.[period] ?? [], showSolar, timeZone);
    const formatRate = (value) => Number.isFinite(value) ? `€ ${rate.format(value)}/kWh` : "—";
    show("import-price", online ? formatRate(attrs.current_price) : "—");
    show("export-price", online ? formatRate(attrs.current_export_price) : "—");
    show("export-source", online ? (exportSources[attrs.export_rate_source] ?? "—") : "—");
    const exportNotes = [];
    if (Number.isFinite(attrs.observed_tax_correction) && attrs.observed_tax_correction > 0) {
      exportNotes.push(`Indicatieve correctie energiebelasting over 2026: ${money.format(attrs.observed_tax_correction)} op basis van gemeten import en export. De jaarfactuur gebruikt de volledige meetperiode.`);
    }
    if (attrs.unpriced_export_kwh > 0) {
      exportNotes.push(`${energy.format(attrs.unpriced_export_kwh)} kWh teruglevering sinds de start heeft geen tarief gekregen.`);
    }
    const exportNote = this.shadowRoot.getElementById("export-note");
    exportNote.hidden = exportNotes.length === 0;
    exportNote.textContent = exportNotes.join(" ");
    show("health", online ? "Beschikbaar" : "Wacht op meetdata");
    show("last-measurement", displayDate(attrs.last_measurement, {
      dateStyle: "short", timeStyle: "short",
    }, timeZone));

    const solarNote = this.shadowRoot.getElementById("solar-note");
    solarNote.hidden = Boolean(configured.solar && configured.grid_export);
    solarNote.textContent = "Koppel zonne-opwek en teruglevering in de integratie voor het volledige zonneoverzicht.";
  }
  _renderChart(period, series, showSolar, timeZone) {
    const node = (id) => this.shadowRoot.getElementById(id);
    const signature = JSON.stringify([period, series, showSolar, timeZone]);
    if (signature === this._chartSignature) return;
    this._chartSignature = signature;
    const values = series.flatMap(([, battery, solar]) => showSolar ? [battery, solar] : [battery]).filter(Number.isFinite);
    node("chart-title").textContent = `Geschatte besparing · ${chartTitles[period]}`;
    node("chart-empty").hidden = values.length > 0;
    node("chart-scroll").hidden = values.length === 0;
    this.shadowRoot.querySelector(".legend .series-solar").hidden = !showSolar;
    const detail = node("chart-value");
    detail.textContent = "";
    const bars = node("bars");
    bars.replaceChildren();
    if (!values.length) return;

    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const scale = max - min || 1;
    const zero = max / scale;
    bars.style.setProperty("--zero", `calc((100% - 26px) * ${zero})`);
    bars.style.minWidth = `${series.length * 32}px`;
    node("chart-range").textContent = `${money.format(min)} tot ${money.format(max)}`;

    const tickEvery = Math.max(1, Math.ceil(series.length / 12));
    series.forEach(([key, battery, solar], index) => {
      const label = chartLabel(key, period, timeZone);
      const point = document.createElement("div");
      point.className = "point";
      const items = [["battery", "Accu", battery]];
      if (showSolar) items.push(["solar", "Zon", solar]);
      const summary = items
        .filter(([, , value]) => Number.isFinite(value))
        .map(([, name, value]) => `${name} ${money.format(value)}`)
        .join(" · ");
      if (summary) {
        const description = `${label} · ${summary}`;
        point.tabIndex = 0;
        point.title = description;
        point.setAttribute("role", "img");
        point.setAttribute("aria-label", description);
        for (const event of ["pointerenter", "focus", "click"]) {
          point.addEventListener(event, () => { detail.textContent = description; });
        }
      }
      for (const [kind, , value] of items) {
        if (!Number.isFinite(value)) continue;
        const bar = document.createElement("span");
        bar.className = `bar series-${kind}`;
        bar.style.top = `${(zero - Math.max(0, value) / scale) * 100}%`;
        bar.style.height = `${Math.abs(value) / scale * 100}%`;
        point.append(bar);
      }
      if (index % tickEvery === 0) {
        const tick = document.createElement("span");
        tick.className = "tick";
        tick.textContent = label;
        point.append(tick);
      }
      bars.append(point);
    });
  }

}

if (!customElements.get("jackery-savings-panel")) {
  customElements.define("jackery-savings-panel", JackerySavingsPanel);
}
