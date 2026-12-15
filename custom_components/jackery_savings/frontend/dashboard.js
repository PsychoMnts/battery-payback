import {
  batteryResult, dayLabel, energy, estimatePayback, money, monthLabel,
  renderActivity, renderComparison,
} from "./insights.js";
import { contractPeriod } from "./contracts.js";

const rate = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 4, minimumFractionDigits: 2 });
const customRate = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 5, minimumFractionDigits: 2 });

const percent = new Intl.NumberFormat("nl-NL", { style: "percent", maximumFractionDigits: 1 });
const exportSources = {
  tibber_saldering: "Tibber-voorschot 2026",
  tibber_beursprijs: "Tibber-beursprijs · schatting",
  custom_vast: "Vaste vergoeding uit eigen contract",
  sensor: "Eigen terugleverprijssensor",
  geen_tarief: "Tarief ontbreekt",
};
const periods = { day: "Dag", month: "Maand", year: "Jaar", all: "Sinds begin meting" };
const tabs = { overview: "Overzicht", analysis: "Analyse", payback: "Terugverdientijd", contract: "Contract" };
const requiredMeterNames = {
  battery_charge: "Accu laden",
  battery_discharge: "Accu ontladen",
  grid_import: "Netafname",
};
const chartTitles = { day: "Per uur", month: "Per dag", year: "Per maand", all: "Per maand · laatste 24 maanden" };

function formatRate(value, custom = false) {
  return Number.isFinite(value) ? `€ ${(custom ? customRate : rate).format(value)}/kWh` : "—";
}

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
      ["solar_export_value", "Waarde van teruglevering · schatting", "money", ["solar", "grid_export"]],
      ["solar_to_battery_value", "Waarde van zonnestroom naar accu", "money", ["solar", "pv_charge"]],
    ],
  },
  {
    title: "Net en tarieven",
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
    this._tab = "overview";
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
        [hidden] { display: none !important; }
        .tabs, .navigation {
          display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block-end: 12px;
        }
        .tabs { border-bottom: 1px solid var(--divider-color); gap: 16px; }
        .tabs button, .navigation button {
          font: inherit; color: inherit; background: transparent; padding: 8px 12px;
          border: 0; cursor: pointer;
        }
        .tabs button { border-bottom: 3px solid transparent; }
        .tabs button[aria-pressed="true"] { border-color: var(--primary-color); font-weight: 650; }
        @media (max-width: 480px) {
          .tabs { gap: 4px; }
          .tabs button { padding-inline: 8px; }
        }
        .navigation button { border: 1px solid var(--divider-color); border-radius: 8px; }
        .navigation button:disabled { opacity: .46; cursor: default; }
        .day-score {
          padding: 16px; margin-block-end: 16px; background: var(--secondary-background-color);
        }
        .day-score strong { font-size: clamp(1.15rem, 3vw, 1.65rem); text-align: start; }
        .day-score p { margin-block-start: 5px; }
        .stack > section { margin-block-end: 16px; }
        .table-wrap { overflow-x: auto; }
        table { border-collapse: collapse; width: 100%; font-size: .9rem; }
        th, td { padding: 10px 12px; border-block-start: 1px solid var(--divider-color); text-align: end; white-space: nowrap; }
        th:first-child { text-align: start; }
        #activity { display: block; width: 100%; height: 305px; }
        #activity:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -2px; }
        #activity-day {
          color: inherit; background: var(--secondary-background-color, var(--card-background-color));
          border: 1px solid var(--divider-color); border-radius: 6px; font: inherit; padding: 3px 6px;
        }
        .activity-legend { padding-inline: 16px; }
        [aria-labelledby="activity-title"] {
          --activity-grid: #497ec7;
          --activity-solar: #bf721c;
          --activity-output: #209979;
          --activity-mixed: #9964c6;
          --activity-idle: #8c99a5;
          --activity-price: #c87328;
        }
        .activity-legend span:nth-child(1) { --series-color: var(--activity-grid); }
        .activity-legend span:nth-child(2) { --series-color: var(--activity-solar); }
        .activity-legend span:nth-child(3) { --series-color: var(--activity-output); }
        .activity-legend span:nth-child(4) { --series-color: var(--activity-mixed); }
        .activity-legend span:nth-child(5) { --series-color: var(--activity-idle); }
        .settings-link { color: var(--primary-color); }
        .payback-heading {
          display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
          gap: 12px 24px; padding: 4px 0 16px;
        }
        .payback-heading h2 { padding: 0; font-size: 1.35rem; }
        .payback-heading p { margin-block-start: 4px; }
        .payback-heading a {
          padding: 7px 12px; border: 1px solid var(--divider-color); border-radius: 8px;
        }
        .payback-forecast {
          padding: clamp(16px, 3vw, 28px); border-block-start: 3px solid var(--primary-color);
          background: color-mix(in srgb, var(--primary-color) 7%, var(--ha-card-background, var(--card-background-color)));
        }
        .payback-forecast h3, .payback-breakdown h3 { margin: 0; font-size: 1rem; }
        .payback-outlook { display: flex; flex-wrap: wrap; align-items: baseline; gap: 16px 40px; }
        .payback-outlook > div { flex: 1 1 200px; }
        .payback-outlook strong { display: block; margin-block-start: 6px; text-align: start; }
        #purchase-date { font-size: clamp(1.35rem, 3.5vw, 2rem); line-height: 1.2; }
        #purchase-remaining { font-size: clamp(1.2rem, 2.7vw, 1.6rem); }
        .payback-muted { color: var(--secondary-text-color); font-size: .9rem; }
        .payback-progress { margin-block-start: 20px; }
        .payback-progress label { display: block; margin-block-end: 6px; }
        .payback-progress progress { display: block; width: 100%; height: 10px; accent-color: var(--primary-color); }
        .dashboard-grid.payback-breakdown { grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); }
        .payback-breakdown h3 { padding: 16px; }
        .payback-breakdown dl { margin: 0; }
        .payback-breakdown dd { margin: 0; font-weight: 650; text-align: end; font-variant-numeric: tabular-nums; }
        .payback-breakdown .note { border-block-start: 1px solid var(--divider-color); }
        .payback-method { padding: 12px 0; }
        .payback-method summary { width: fit-content; cursor: pointer; }
        .payback-method p { margin-block-start: 8px; max-width: 70ch; }
        .contract-copy { display: grid; gap: 12px; padding: 0 16px 16px; }
        .contract-details { margin-block-end: 16px; }
        .contract-formula { padding: 10px 12px; border-radius: 8px; background: var(--secondary-background-color); }
        #contract-import-price, #contract-export-price, [data-contract-rate] { white-space: nowrap; }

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
      <header><ha-menu-button></ha-menu-button><h1>Battery Payback</h1></header>
      <main>
        <nav class="tabs" aria-label="Battery Payback">
          ${Object.entries(tabs).map(([key, label]) => `<button type="button" data-tab="${key}" aria-pressed="${key === this._tab}">${label}</button>`).join("")}
        </nav>
        <div id="view-overview">
        <section class="day-score" aria-label="Dagscore">
          <strong id="score">Vandaag · wacht op meetgegevens</strong>
          <p id="score-details"></p>
        </section>
        <div class="periods" role="group" aria-label="Meetperiode">
          ${Object.entries(periods).map(([key, label]) => `<button type="button" data-period="${key}" aria-pressed="${key === this._period}">${label}</button>`).join("")}
        </div>
        <div id="overview-navigation"></div>
        <div class="navigation" id="day-navigation" aria-label="Dag kiezen" hidden>
          <button type="button" data-day="-1">← Vorige dag</button>
          <strong id="selected-day" aria-live="polite"></strong>
          <button type="button" data-day="1">Volgende dag →</button>
        </div>
        <p class="period-label" id="period-label"></p>
        <p class="period-note" id="period-note"></p>
        <div class="dashboard-grid">
          ${groups.map(({ title, icon, accent, rows }) => `
            <section class="${accent}" aria-label="${title}">
              <h2><ha-icon icon="${icon}" aria-hidden="true"></ha-icon>${title}</h2>
              ${rows.map((row, i) => metricRow(row, i === 0 && accent !== "grid")).join("")}
              ${accent === "battery" ? `
                <div class="info"><span>Geschat praktijkrendement (RTE)</span><strong id="measured-rte" aria-live="polite">Wacht op meetgegevens</strong></div>
                <p class="note" id="measured-rte-note"></p>
                <div class="info"><span>Ingesteld modelrendement</span><strong id="model-rte">—</strong></div>
                <div class="info"><span>SOC over gekozen periode</span><strong id="overview-soc">—</strong></div>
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
            <p class="note" id="meter-issue-note" hidden>
              <span id="meter-issue-text"></span>
              <a class="settings-link" id="meter-settings">Sensoren aanpassen</a>
            </p>
            <p class="note">De eurobedragen zijn schattingen op basis van meetintervallen.</p>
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
        </div>
        <div class="stack" id="view-analysis" hidden>
          <section aria-labelledby="activity-title">
            <h2 id="activity-title">Accuactiviteit en stroomprijs</h2>
            <div class="navigation activity-legend">
              <label for="activity-day">Meetdag</label>
              <select id="activity-day"></select>
            </div>
            <div class="legend activity-legend">
              <span>Laden uit net/AC</span><span>Laden uit PV</span><span>Ontladen</span>
              <span>Gemengd</span><span>Stilstand</span>
            </div>
            <canvas id="activity" hidden tabindex="0" aria-describedby="activity-detail"
              aria-label="Tijdlijn. Gebruik de pijltjestoetsen om een meetinterval te bekijken."></canvas>
            <p class="note" id="activity-detail"></p>
            <div class="info"><span>SOC bij eerste en laatste meting</span><strong id="day-soc">—</strong></div>
            <p class="note">De oranje lijn is het inkooptarief. Laden staat onder nul en ontladen boven nul. Bij vertraagde tellerupdates kunnen balken meerdere meetintervallen beslaan. Selecteer een meetinterval voor de gemeten waarden per bron. Onderbrekingen blijven leeg of grijs.</p>
          </section>
          <section>
            <h2>Maanden vergelijken</h2>
            <div id="analysis-navigation" class="activity-legend"></div>
            <div class="table-wrap"><table id="comparison"></table></div>
            <p class="note">De lopende maand telt tot de laatste meting. Eerdere maanden tonen alle beschikbare boekingen voor die maand. Een streepje betekent dat de meting of periode ontbreekt.</p>
          </section>
        </div>
        <div class="stack" id="view-payback" hidden>
          <div class="payback-heading">
            <div>
              <h2>Terugverdientijd accu</h2>
              <p class="payback-muted" id="investment-description"></p>
            </div>
            <a class="settings-link" id="investment-settings">Aanschafkosten en startdatum instellen</a>
          </div>
          <section class="payback-forecast" aria-labelledby="payback-forecast-title">
            <div class="payback-outlook">
              <div><h3 id="payback-forecast-title">Verwachte terugverdien­datum</h3><strong id="purchase-date">—</strong></div>
              <div><span class="payback-muted">Nog terug te verdienen</span><strong id="purchase-remaining">—</strong></div>
            </div>
            <div class="payback-progress" id="purchase-progress-block" hidden>
              <label class="payback-muted" id="purchase-progress-label" for="purchase-progress"></label>
              <progress id="purchase-progress" max="100" value="0"></progress>
            </div>
          </section>
          <div class="dashboard-grid payback-breakdown">
            <section aria-labelledby="payback-investment-title">
              <h3 id="payback-investment-title">Investering en besparing</h3>
              <dl>
                <div class="info"><dt>Aanschaf en installatie</dt><dd id="purchase-cost">—</dd></div>
                <div class="info"><dt>Geboekt sinds aanschaf</dt><dd id="purchase-known">—</dd></div>
                <div class="info"><dt>Geschat voor ontbrekende dagen</dt><dd id="purchase-history">—</dd></div>
              </dl>
            </section>
            <section aria-labelledby="payback-data-title">
              <h3 id="payback-data-title">Gegevens voor de prognose</h3>
              <dl>
                <div class="info"><dt>Gemiddelde nettobesparing</dt><dd id="purchase-rate">—</dd></div>
                <div class="info"><dt>Bruikbare meetdagen</dt><dd id="purchase-days">—</dd></div>
                <div class="info" id="purchase-period-row" hidden><dt>Eerste en laatste meetdag</dt><dd id="purchase-period"></dd></div>
              </dl>
              <p class="note" id="investment-summary" aria-live="polite" hidden></p>
            </section>
          </div>
          <details class="payback-method payback-muted">
            <summary>Hoe wordt de prognose berekend?</summary>
            <p>Voor het daggemiddelde tellen afgeronde meetdagen sinds de startdatum van de accu mee, tot 365 kalenderdagen terug. Er zijn minstens 7 meetdagen nodig met elk minstens 22 uur bruikbare metingen.</p>
            <p>Met dit gemiddelde schatten we ook hele dagen zonder boeking als het archief daar voldoende zekerheid over geeft. De prognose gebruikt alleen de netto accubesparing.</p>
          </details>
        </div>
        <div class="stack" id="view-contract" hidden>
          <battery-payback-contracts id="contract-manager" hidden></battery-payback-contracts>
          <section aria-labelledby="contract-title">
            <h2 id="contract-title">Actueel contract</h2>
            <div class="info"><span>Contractnaam</span><strong id="contract-name">—</strong></div>
            <div class="info"><span>Geldigheid</span><strong id="contract-period">—</strong></div>
            <div class="info"><span>Energieleverancier</span><strong id="contract-supplier">—</strong></div>
            <div class="info"><span>Regeling bij laatste meting</span><strong id="contract-regime">—</strong></div>
            <div class="info"><span>Afnameprijs nu</span><strong id="contract-import-price">—</strong></div>
            <div class="info"><span>Terugleverprijs nu</span><strong id="contract-export-price">—</strong></div>
            <div class="info"><span>Bron terugleverprijs</span><strong id="contract-export-source">—</strong></div>
            <p class="note"><a class="settings-link" id="contract-settings">Sensoren en accu-instellingen</a></p>
          </section>
          <div class="dashboard-grid contract-details" data-contract-provider="tibber" hidden>
            <section aria-labelledby="contract-2026-title">
              <h2 id="contract-2026-title">Tot en met 31 december 2026</h2>
              <div class="contract-copy">
                <p>Tibber rekent voor afname de beursprijs per kwartier plus inkoopvergoeding, energiebelasting en btw. Battery Payback leest die all-in prijs uit je stroomprijssensor.</p>
                <p>Bij teruglevering benadert Battery Payback het maandelijkse voorschot van Tibber met deze formule.</p>
                <p class="contract-formula"><b>Terugleverprijs</b> = all-in prijs − verkoopvergoeding</p>
                <p>Op de jaarafrekening saldeert Tibber de energiebelasting tot het aantal kWh dat je hebt afgenomen. Bij meer teruglevering corrigeert Tibber de eerder vergoede energiebelasting over het overschot. Ook in 2027 kun je nog een correctiefactuur over 2026 krijgen.</p>
                <p class="contract-formula"><b>Indicatieve jaarcorrectie</b> = teruggeleverde kWh boven de gemeten jaarafname × <span id="contract-tax-2026">—</span> (eerste belastingschijf)</p>
              </div>
              <div class="info"><span>Ingestelde verkoopvergoeding incl. btw</span><strong data-contract-rate="sale_fee_2026">—</strong></div>
              <div class="info"><span>Geschatte correctie over gemeten 2026</span><strong id="contract-correction">—</strong></div>
              <p class="note"><a class="settings-link" href="https://support.tibber.com/hc/nl/articles/48146861121809-Hoe-werkt-salderen-bij-Tibber" target="_blank" rel="noopener noreferrer">Tibber over salderen in 2026</a></p>
            </section>
            <section aria-labelledby="contract-2027-title">
              <h2 id="contract-2027-title">Vanaf 1 januari 2027</h2>
              <div class="contract-copy">
                <p>Afname en teruglevering worden apart afgerekend. Voor alle netafname betaal je de all-in prijs. Tibber gaat voor teruglevering uit van de kale beursprijs per kwartier. De verkoopvergoeding vervalt.</p>
                <p>Battery Payback leidt in 2027 de beursprijs af uit je stroomprijssensor. De belasting en inkoopvergoeding in de formule zijn inclusief btw.</p>
                <p class="contract-formula"><b>Geschatte terugleverprijs</b> = (all-in prijs − energiebelasting − inkoopvergoeding) ÷ <span id="contract-vat-factor">—</span></p>
                <p>De beursprijs van een kwartier kan negatief zijn. Vanaf 2028 heeft Battery Payback een eigen terugleverprijssensor nodig zolang er geen tarief voor dat jaar is toegevoegd.</p>
              </div>
              <div class="info"><span>Ingestelde energiebelasting incl. btw</span><strong data-contract-rate="energy_tax_2027">—</strong></div>
              <div class="info"><span>Ingestelde inkoopvergoeding incl. btw</span><strong data-contract-rate="purchase_fee_2027">—</strong></div>
              <p class="note"><a class="settings-link" href="https://support.tibber.com/hc/nl/articles/53156925897233-Salderen-vanaf-2027" target="_blank" rel="noopener noreferrer">Tibber over teruglevering vanaf 2027</a></p>
            </section>
          </div>
          <div class="dashboard-grid contract-details" data-contract-provider="custom" hidden>
            <section aria-labelledby="custom-rates-title">
              <h2 id="custom-rates-title">Eigen tarieven</h2>
              <div class="info"><span>Afnametarief</span><strong id="custom-import-mode"></strong></div>
              <div class="info" data-custom-mode="single" hidden><span>Enkeltarief</span><strong data-contract-rate="single_rate">—</strong></div>
              <div class="info" data-custom-mode="dual" hidden><span>Normaaltarief</span><strong data-contract-rate="peak_rate">—</strong></div>
              <div class="info" data-custom-mode="dual" hidden><span>Daltarief</span><strong data-contract-rate="off_peak_rate">—</strong></div>
              <div class="info" data-custom-mode="dual" hidden><span>Daluren</span><strong id="custom-off-peak"></strong></div>
              <div class="info"><span>Vaste terugleverprijs</span><strong data-contract-rate="export_rate">—</strong></div>
            </section>
            <section aria-labelledby="custom-fixed-title">
              <h2 id="custom-fixed-title">Vaste bedragen per jaar</h2>
              <div class="info"><span>Vaste leveringskosten</span><strong data-annual-cost="annual_supply_cost">—</strong></div>
              <div class="info"><span>Netbeheerkosten</span><strong data-annual-cost="annual_grid_cost">—</strong></div>
              <div class="info"><span>Vermindering energiebelasting</span><strong data-annual-cost="annual_tax_credit">—</strong></div>
            </section>
            <section id="custom-bracket-section" aria-labelledby="custom-brackets-title" hidden>
              <h2 id="custom-brackets-title">Vaste terugleverkosten</h2>
              <div class="info"><span>Gemeten teruglevering bij dit contract dit jaar</span><strong id="custom-observed-export">—</strong></div>
              <div class="info"><span>Jaarbedrag bij dit volume</span><strong id="custom-estimated-export-cost">—</strong></div>
              <details class="note">
                <summary>Alle staffels</summary>
                <div id="custom-brackets"></div>
              </details>
              <p class="note">De indicatie gebruikt de beschikbare metingen van dit kalenderjaar. Voor de factuur is de afrekenperiode van je leverancier bepalend.</p>
            </section>
          </div>
          <section aria-labelledby="contract-accounting-title">
            <h2 id="contract-accounting-title">Van tarief naar schatting</h2>
            <div class="contract-copy">
              <p>Battery Payback vermenigvuldigt per meetinterval de gemeten kWh met de beschikbare prijs. Een ingestelde netto terugleverprijssensor heeft voorrang op het afgeleide tarief. Netto accuresultaat is de waarde van ontladen min de laadkosten.</p>
              <p>De schatting gaat over variabele kosten en opbrengsten per kWh. Vaste leveringskosten, netbeheerkosten, de vaste vermindering energiebelasting en correcties op je factuur vallen buiten de geschatte besparing.</p>
              <p>Van 1 januari 2027 tot 1 januari 2030 geldt een wettelijke terugleververgoeding van minimaal 50% van het kale leveringstarief. De vergoeding mag over ten minste een maand gewogen gemiddeld niet negatief zijn. Het dashboard schat de prijs per meetinterval.</p>
              <p><a class="settings-link" href="https://consument.acm.nl/elektriciteit-en-gas/duurzame-energie/wat-is-salderen" target="_blank" rel="noopener noreferrer">ACM ConsuWijzer over salderen en terugleveren</a></p>
            </div>
          </section>
        </div>
        <template id="month-controls">
        <div class="navigation" id="month-navigation" aria-label="Maand kiezen">
          <button type="button" data-month="-1">← Vorige maand</button>
          <strong id="selected-month"></strong>
          <button type="button" data-month="1">Volgende maand →</button>
        </div>
        </template>
      </main>`;
    this._monthControls = this.shadowRoot.getElementById("month-controls").content.firstElementChild.cloneNode(true);
    this._metrics = groups.flatMap(({ rows }) => rows).map(([key, , unit, inputs]) => ({
      key, unit, inputs,
      button: this.shadowRoot.querySelector(`[data-metric="${key}"]`),
    }));
    this.shadowRoot.addEventListener("click", (event) => {
      const tab = event.target.closest("button[data-tab]")?.dataset.tab;
      if (tab) {
        this._tab = tab;
        this._update();
      }
      const offset = Number(event.target.closest("button[data-month]")?.dataset.month);
      if (offset) {
        const next = this._months[this._monthIndex + offset];
        this._selectedMonth = next === this._months.at(-1) ? null : next;
        this._update();
      }
      const dayOffset = Number(event.target.closest("button[data-day]")?.dataset.day);
      if (dayOffset) {
        const next = this._days[this._dayIndex + dayOffset];
        this._selectedDay = next === this._days.at(-1) ? null : next;
        this._update();
      }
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
    this.shadowRoot.getElementById("activity-day").addEventListener("change", (event) => {
      this._activityDay = event.target.value;
      this._update();
    });
    this._activityResize = new ResizeObserver(() => this._drawActivity?.());
  }

  connectedCallback() {
    this._activityResize.observe(this.shadowRoot.getElementById("activity"));
  }

  disconnectedCallback() {
    this._activityResize.disconnect();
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
    const today = dashboard?.today;
    const dayHistory = dashboard?.day_history ?? {};
    this._days = today ? [...Object.keys(dayHistory).sort(), today] : [];
    const day = this._days.includes(this._selectedDay) ? this._selectedDay : today;
    this._dayIndex = this._days.indexOf(day);
    const pastDay = period === "day" ? dayHistory[day] : undefined;
    const months = dashboard?.months ?? {};
    const thisMonth = today?.slice(0, 7);
    this._months = [...new Set([...Object.keys(months), thisMonth].filter(Boolean))].sort();
    const month = this._months.includes(this._selectedMonth) ? this._selectedMonth : thisMonth;
    this._monthIndex = this._months.indexOf(month);
    const isPastMonth = period === "month" && month !== thisMonth;
    const totals = (isPastMonth ? months[month] : pastDay?.totals ?? dashboard?.totals?.[period]) ?? {};
    const allTime = period === "all";
    const online = health?.state === "on";
    const node = (id) => this.shadowRoot.getElementById(id);
    const show = (id, value) => { node(id).textContent = value; };
    for (const tab of Object.keys(tabs)) {
      node(`view-${tab}`).hidden = tab !== this._tab;
      this.shadowRoot.querySelector(`[data-tab="${tab}"]`).setAttribute("aria-pressed", String(tab === this._tab));
    }
    if (this._tab === "contract") {
      node("contract-manager").update(this._hass, this._entryId, `${attrs.contract?.revision}:${dashboard?.today}`);
      this._updateContract(attrs, online);
      return;
    }
    const navHost = this._tab === "analysis" ? node("analysis-navigation") : node("overview-navigation");
    if (this._monthControls.parentElement !== navHost) navHost.append(this._monthControls);
    this._monthControls.hidden = !month || (this._tab === "overview" && period !== "month");
    this._monthControls.querySelector("#selected-month").textContent = monthLabel(month);
    this._monthControls.querySelector('[data-month="-1"]').disabled = this._monthIndex <= 0;
    this._monthControls.querySelector('[data-month="1"]').disabled = this._monthIndex >= this._months.length - 1;

    const dayNavigation = node("day-navigation");
    dayNavigation.hidden = period !== "day" || !day;
    show("selected-day", day ? displayDate(`${day}T00:00:00Z`, { dateStyle: "long" }, "UTC") : "—");
    dayNavigation.querySelector('[data-day="-1"]').disabled = this._dayIndex <= 0;
    dayNavigation.querySelector('[data-day="1"]').disabled = this._dayIndex >= this._days.length - 1;
    const showSolar = Boolean(configured.solar && configured.grid_export);
    const dayTotals = pastDay?.totals ?? dashboard?.totals?.day;
    const battery = batteryResult(dayTotals);
    const solar = showSolar ? dayTotals?.solar_savings : null;
    const total = (battery ?? 0) + (solar ?? 0);
    const scoreDay = pastDay ? dayLabel(day) : "Vandaag";
    const score = battery === null && !Number.isFinite(solar) ? `${scoreDay} · wacht op meetgegevens` :
      total < 0 ? `${scoreDay} ${money.format(-total)} geschatte meerkosten` :
        `${scoreDay} ${money.format(total)} geschat bespaard`;
    show("score", score);
    show("score-details", `Accu ${battery === null ? "—" : money.format(battery)} · Zonnepanelen ${Number.isFinite(solar) ? money.format(solar) : "—"}`);

    const socKey = { day, month, year: thisMonth?.slice(0, 4), all: "all" }[period];
    this._showSoc(node("overview-soc"), attrs.soc_boundaries?.[period]?.[socKey], timeZone);
    if (this._tab === "analysis") {
      this._updateAnalysis(attrs, configured, months, month, showSolar, timeZone);
    }
    if (this._tab === "payback") {
      const value = Number(states.get("battery_net_savings")?.state);
      this._updatePayback(attrs, dashboard, value);
    }
    if (this._tab !== "overview") return;
    for (const button of this.shadowRoot.querySelectorAll("[data-period]")) {
      button.setAttribute("aria-pressed", String(button.dataset.period === period));
    }
    show("period-label", allTime ? periods.all :
      period === "year" ? displayDate(attrs.last_measurement, { year: "numeric" }, timeZone) : "");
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
      button.hidden = key === "solar_to_battery_value" && !configured.pv_charge;
      const number = allTime ? read(key) : (derived[key] ?? read(key));
      const ready = Number.isFinite(number) && (pastDay
        ? inputs.every((input) => configured[input] === true)
        : online && inputs.every((input) => available[input] === true));
      const value = ready ? (unit === "money" ? money.format(number) : `${energy.format(number)} kWh`) : "—";
      button.lastElementChild.textContent = value;
      button.disabled = !ready || !allTime || !state;
      if (!button.disabled) button.dataset.entity = state.entity_id;
      else delete button.dataset.entity;
    }
    this._showMeasuredRte(attrs.battery_efficiency);
    show("model-rte", Number.isFinite(efficiency) ? percent.format(efficiency) : "—");
    const series = isPastMonth
      ? (dashboard?.days ?? []).filter(([date]) => date.startsWith(month))
      : pastDay?.hours ?? dashboard?.series?.[period] ?? [];
    this._renderChart(period, series, showSolar, timeZone);
    show("chart-empty", pastDay ? "Er zijn geen uurgegevens bewaard voor deze dag." : "Nog geen meetpunten voor deze periode.");
    const custom = attrs.contract?.supplier === "custom";
    show("import-price", online ? formatRate(attrs.current_price, custom) : "—");
    show("export-price", online ? formatRate(attrs.current_export_price, custom) : "—");
    show("export-source", online ? (exportSources[attrs.export_rate_source] ?? "—") : "—");
    const exportNotes = [];
    if (Number.isFinite(attrs.observed_tax_correction) && attrs.observed_tax_correction > 0) {
      exportNotes.push(`Indicatieve correctie energiebelasting over 2026: ${money.format(attrs.observed_tax_correction)} op basis van gemeten import en export. De jaarfactuur gebruikt de volledige meetperiode.`);
    }
    if (attrs.unpriced_export_kwh > 0) {
      exportNotes.push(`${energy.format(attrs.unpriced_export_kwh)} kWh teruglevering sinds de start heeft geen tarief gekregen.`);
    }
    if (attrs.unpriced_import_kwh > 0) {
      exportNotes.push(`${energy.format(attrs.unpriced_import_kwh)} kWh netafname sinds de start heeft geen tarief gekregen.`);
    }
    const exportNote = this.shadowRoot.getElementById("export-note");
    exportNote.hidden = exportNotes.length === 0;
    exportNote.textContent = exportNotes.join(" ");
    const metersAvailable = available.battery_charge && available.battery_discharge && available.grid_import;
    const meterIssues = Object.entries(attrs.meter_issues ?? {});
    show("health", online ? "Beschikbaar" : metersAvailable ? "Tarief ontbreekt"
      : meterIssues.length ? "Verwerking gepauzeerd" : "Wacht op meetdata");
    const issueNote = node("meter-issue-note");
    issueNote.hidden = !meterIssues.length;
    if (meterIssues.length) {
      const labels = meterIssues.map(([key, entity]) => entity ? `${requiredMeterNames[key]} (${entity})` : requiredMeterNames[key]);
      show("meter-issue-text", `Geen geldige energiemeting voor ${labels.join(", ")}. `);
      const settings = node("meter-settings");
      settings.href = attrs.settings_url ?? "/config/integrations";
      settings.hidden = !this._hass.user?.is_admin;
    }
    show("last-measurement", displayDate(attrs.last_measurement, {
      dateStyle: "short", timeStyle: "short",
    }, timeZone));

    const solarNote = this.shadowRoot.getElementById("solar-note");
    solarNote.hidden = Boolean(configured.solar && configured.grid_export);
    solarNote.textContent = "Koppel zonne-opwek en teruglevering in de integratie voor het volledige zonneoverzicht.";
  }

  _updateContract(attrs, online) {
    const node = (id) => this.shadowRoot.getElementById(id);
    const show = (id, value) => { node(id).textContent = value; };
    const contract = attrs.contract;
    const custom = contract?.supplier === "custom";
    const regimes = { saldering: "Met saldering", geen_saldering: "Zonder saldering" };
    show("contract-name", contract?.name ?? "Geen actief contract");
    show("contract-period", contract?.id ? contractPeriod(contract) : "—");
    show("contract-supplier", contract?.supplier_name ?? "—");
    show("contract-regime", regimes[attrs.billing_regime] ?? "—");
    show("contract-import-price", online ? formatRate(attrs.current_price, custom) : "—");
    show("contract-export-price", online ? formatRate(attrs.current_export_price, custom) : "—");
    const source = attrs.export_rate_source === "sensor" && !Number.isFinite(attrs.current_export_price)
      ? "Eigen terugleverprijssensor niet beschikbaar"
      : exportSources[attrs.export_rate_source];
    show("contract-export-source", online ? (source ?? "—") : "—");
    node("contract-settings").href = attrs.settings_url ?? "/config/integrations";
    node("contract-settings").hidden = !this._hass?.user?.is_admin;
    for (const details of this.shadowRoot.querySelectorAll("[data-contract-provider]")) {
      details.hidden = details.dataset.contractProvider !== contract?.supplier;
    }
    for (const field of this.shadowRoot.querySelectorAll("[data-contract-rate]")) {
      field.textContent = formatRate(contract?.rates?.[field.dataset.contractRate], custom);
    }
    show("contract-tax-2026", formatRate(contract?.provisional_energy_tax_2026));
    show("contract-vat-factor", Number.isFinite(contract?.vat_factor) ? rate.format(contract.vat_factor) : "—");
    show("contract-correction", Number.isFinite(attrs.observed_tax_correction)
      ? money.format(attrs.observed_tax_correction) : "—");
    if (custom) this._updateCustomContract(contract, attrs.contract_estimate);
  }

  _updateCustomContract(contract, estimate) {
    const node = (id) => this.shadowRoot.getElementById(id);
    const modes = { single: "Enkeltarief", dual: "Dubbeltarief", sensor: "Prijssensor" };
    const formatMoney = (value) => Number.isFinite(value) ? money.format(value) : "—";
    node("custom-import-mode").textContent = modes[contract.import_mode] ?? "—";
    for (const row of this.shadowRoot.querySelectorAll("[data-custom-mode]")) {
      row.hidden = row.dataset.customMode !== contract.import_mode;
    }
    node("custom-off-peak").textContent = `${contract.off_peak_start}–${contract.off_peak_end}${
      contract.off_peak_weekends ? " en het hele weekend" : ""
    }`;
    for (const field of this.shadowRoot.querySelectorAll("[data-annual-cost]")) {
      field.textContent = formatMoney(contract.annual_costs?.[field.dataset.annualCost]);
    }
    node("custom-observed-export").textContent = Number.isFinite(estimate?.observed_export)
      ? `${energy.format(estimate.observed_export)} kWh` : "—";
    node("custom-estimated-export-cost").textContent = formatMoney(estimate?.annual_export_cost);

    const brackets = contract.export_brackets ?? [];
    node("custom-bracket-section").hidden = brackets.length === 0;
    const signature = JSON.stringify(brackets);
    if (this._customBracketsSignature !== signature) {
      this._customBracketsSignature = signature;
      const rows = brackets.map(([upper, cost], index) => {
        const row = document.createElement("div");
        const label = document.createElement("span");
        const amount = document.createElement("strong");
        row.className = "info";
        label.textContent = Number.isFinite(upper) ? `T/m ${energy.format(upper)} kWh`
          : index ? `Meer dan ${energy.format(brackets[index - 1][0])} kWh` : "Elk volume";
        amount.textContent = formatMoney(cost);
        row.append(label, amount);
        return row;
      });
      node("custom-brackets").replaceChildren(...rows);
    }
  }

  _showMeasuredRte(rte) {
    const value = this.shadowRoot.getElementById("measured-rte");
    const note = this.shadowRoot.getElementById("measured-rte-note");
    const details = [];
    let headline = "Wacht op meetgegevens";
    if (!rte) {
      details.push("Battery Payback heeft nog geen RTE-meetstatus ontvangen.");
    } else if (rte.status === "no_soc") {
      headline = "SOC-sensor nodig";
      details.push("Koppel een accupercentagesensor om het praktijkrendement te schatten.");
    } else if (rte.status === "duplicate_meters") {
      headline = "Controleer de tellers";
      details.push("Een energieteller is meer dan één keer gekoppeld. Gebruik elke accuteller één keer.");
    } else {
      headline = rte.low_soc === null ? "Ondergrens leren" : "Cycli verzamelen";
      if (rte.status === "waiting_for_meters") {
        headline = "Wacht op sensoren";
        details.push("Minstens één gekoppelde SOC-sensor of accuteller levert op dit moment geen bruikbare waarde.");
      }
      if (rte.low_soc === null) {
        if (Number.isFinite(rte.matching_days)) {
          details.push(`${rte.matching_days} van ${rte.required_days} afgeronde meetdagen met een lage accustand na ontladen binnen ${energy.format(rte.low_tolerance)} procentpunt van dezelfde waarde. Een rustpunt van vandaag telt pas na middernacht mee.`);
        } else {
          details.push("De gebruikelijke ondergrens wordt geleerd uit het ontlaadgedrag op meerdere dagen.");
        }
        details.push(`Daarna zijn ${rte.required_cycles} bruikbare cycli nodig voor een percentage.`);
      } else {
        const ready = Number.isFinite(rte.value);
        const progress = ready ? `${rte.cycles} bruikbare cycli` : `${rte.cycles} van ${rte.required_cycles} bruikbare cycli`;
        details.push(`Laatste ${rte.window_days} dagen · ${progress} · ondergrens rond ${energy.format(rte.low_soc)}% SOC.`);
        if (!ready && Number.isFinite(rte.min_cycle_kwh)) {
          details.push(`Een cyclus telt mee als de accu vanaf die ondergrens minstens ${energy.format(rte.min_rise)} procentpunt stijgt, minstens ${energy.format(rte.min_cycle_kwh)} kWh laadt én ontlaadt en weer rond de ondergrens tot rust komt. Aan beide kanten is ${rte.rest_minutes} minuten rust nodig.`);
        }
        if (rte.cycles > 0) {
          details.push(`${energy.format(rte.discharged_kwh)} kWh ontladen ÷ ${energy.format(rte.charged_kwh)} kWh geladen.`);
        }
      }
      if (rte.rejected_cycles > 0) {
        details.push(`Aantal uitgesloten cycli met een uitkomst boven 100% · ${rte.rejected_cycles}.`);
      }
    }
    value.textContent = Number.isFinite(rte?.value) ? percent.format(rte.value) : headline;
    note.textContent = details.join(" ");
  }

  _showSoc(node, boundary, timeZone) {
    if (!boundary) {
      node.textContent = "—";
      node.removeAttribute("title");
      return;
    }
    const [first, start, last, end] = boundary;
    node.textContent = start === end ? `${energy.format(first)}% · één meting` :
      `${energy.format(first)}% → ${energy.format(last)}%`;
    const format = (stamp) => displayDate(stamp, { dateStyle: "short", timeStyle: "short" }, timeZone);
    node.title = `Eerste meting: ${format(start)} · Laatste meting: ${format(end)}`;
  }

  _updateAnalysis(attrs, configured, months, month, showSolar, timeZone) {
    const node = (id) => this.shadowRoot.getElementById(id);
    const select = node("activity-day");
    const samples = attrs.battery_samples ?? [];
    const days = [...new Set(samples.map(([date]) => date.slice(0, 10)))].reverse();
    if (JSON.stringify(days) !== this._activityDays) {
      this._activityDays = JSON.stringify(days);
      select.replaceChildren(...days.map((day) => new Option(dayLabel(day), day)));
    }
    const day = days.includes(this._activityDay) ? this._activityDay : days[0];
    select.disabled = !day;
    if (day) select.value = day;
    const points = day ? samples.filter(([stamp]) => stamp.startsWith(day)) : [];
    const signature = JSON.stringify([points, configured.pv_charge, timeZone]);
    if (signature !== this._activitySignature) {
      this._activitySignature = signature;
      this._drawActivity = renderActivity(node("activity"), node("activity-detail"), points, configured, timeZone);
    } else if (this._activityThemes !== this._hass.themes) {
      requestAnimationFrame(() => this._drawActivity?.());
    }
    this._activityThemes = this._hass.themes;
    this._showSoc(node("day-soc"), attrs.soc_boundaries?.day?.[day], timeZone);
    const table = node("comparison");
    const comparisonSignature = JSON.stringify([month, months, showSolar, configured.grid_export]);
    if (comparisonSignature !== this._comparisonSignature) {
      this._comparisonSignature = comparisonSignature;
      table.replaceChildren();
      renderComparison(table, month, months, showSolar, configured.grid_export);
    }
  }

  _updatePayback(attrs, dashboard, lifetime) {
    const node = (id) => this.shadowRoot.getElementById(id);
    const show = (id, value) => { node(id).textContent = value; };
    const plan = attrs.investment ?? {};
    const result = estimatePayback(plan, dashboard, lifetime);
    const format = (value) => Number.isFinite(value) ? money.format(value) : "—";
    const day = (date) => displayDate(date && date + "T12:00Z", { dateStyle: "long" }, "UTC");
    const configured = Number.isFinite(plan.cost) && plan.cost > 0 && plan.date;
    node("investment-settings").href = attrs.settings_url ?? "/config/integrations";
    show("investment-description", configured ? `Accu in gebruik vanaf ${day(plan.date)}` :
      "Stel de aanschafkosten en startdatum in voor een prognose.");
    show("purchase-cost", plan.cost > 0 ? format(plan.cost) : "—");
    show("purchase-known", format(result?.known));
    show("purchase-history", Number.isFinite(result?.historicalEstimate)
      ? `${format(result.historicalEstimate)} · ${result.missingDays} ${result.missingDays === 1 ? "dag" : "dagen"}` : "—");
    show("purchase-remaining", format(result?.remaining));
    show("purchase-date", result?.remaining === 0 ? "Terugverdiend" : day(result?.projectedDate));
    show("purchase-rate", Number.isFinite(result?.dailyRate) ? `${format(result.dailyRate)} per dag` : "—");
    show("purchase-days", result?.usableDays ?? "—");
    node("purchase-period-row").hidden = !result?.firstUsableDay;
    show("purchase-period", result?.usableDays > 1
      ? `${day(result.firstUsableDay)} t/m ${day(result.lastUsableDay)}` : day(result?.firstUsableDay));

    const hasBalance = Number.isFinite(result?.remaining);
    node("purchase-progress-block").hidden = !hasBalance;
    if (hasBalance) {
      const share = Math.max(0, 1 - result.remaining / plan.cost);
      node("purchase-progress").value = share * 100;
      show("purchase-progress-label", `${percent.format(Math.floor(share * 1000) / 1000)} terugverdiend volgens de berekening`);
    }

    const notes = [];
    const progress = result?.measurementProgress;
    if (progress) {
      const unit = progress.daysNeeded === 1 ? "meetdag" : "meetdagen";
      notes.push(`Nog ${progress.daysNeeded} ${unit} nodig voor het minimum van ${progress.requiredDays}. Als elke volgende meetdag meetelt, is het daggemiddelde op zijn vroegst op ${day(progress.earliestDate)} beschikbaar.`);
    }
    if (result?.missingDays === null) notes.push("Het archief is te onvolledig voor een betrouwbare schatting van ontbrekende dagen.");
    if (Number.isFinite(result?.dailyRate) && result.remaining > 0 && !result.projectedDate) {
      notes.push(result.dailyRate <= 0 ? "Bij dit daggemiddelde is er geen verwachte terugverdien­datum."
        : "De verwachte terugverdientijd ligt meer dan 100 jaar in de toekomst.");
    }
    if (configured && !result) {
      notes.push(plan.date > dashboard?.today ? "De startdatum ligt in de toekomst." : "Er zijn nog geen gegevens voor de prognose.");
    }
    show("investment-summary", notes.join(" "));
    node("investment-summary").hidden = !notes.length;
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
